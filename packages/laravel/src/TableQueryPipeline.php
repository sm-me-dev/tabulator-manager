<?php

namespace TabulatorManager\Laravel;

use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Eloquent\Builder as EloquentBuilder;
use Illuminate\Database\Query\Builder as QueryBuilder;
use InvalidArgumentException;

/**
 * Database-agnostic query pipeline for Tabulator.
 * Supports Eloquent and Query Builder queries with allowlisted sorting,
 * relation/scope/grouped filtering, Jalali date ranges, deterministic tie-breakers,
 * and clamped pagination.
 */
final class TableQueryPipeline
{
    /**
     * Build and paginate the query, returning the LengthAwarePaginator.
     * Guaranteed: $paginator->items() is an array, $paginator->getCollection() is a Collection.
     */
    public function paginate(TableDefinition $definition, TableStateDTO $state): LengthAwarePaginator
    {
        $query = ($definition->queryFactory)();
        if (!$query instanceof EloquentBuilder && !$query instanceof QueryBuilder) {
            throw new InvalidArgumentException(
                "Query factory must return a Laravel builder."
            );
        }

        if ($definition->with !== [] && $query instanceof EloquentBuilder) {
            $query->with($definition->with);
        }

        foreach ($state->filters as $f) {
            $columnDef = $definition->columns[$f["field"]] ?? null;
            if (!is_array($columnDef)) {
                continue;
            }
            $op = $f["operator"];
            $val = $f["value"];
            $allowed = $columnDef["operators"] ?? [];
            if (!in_array($op, $allowed, true)) {
                continue;
            }
            if ($val === "" && $op !== "is_null" && $op !== "is_not_null") {
                continue;
            }

            if (isset($columnDef["scope"]) && is_string($columnDef["scope"])) {
                $scopeName = $columnDef["scope"];
                $scopeFn = $definition->scopes[$scopeName] ?? null;
                if ($scopeFn === null) {
                    throw new InvalidArgumentException("Allowlisted scope [{$scopeName}] is not registered.");
                }
                $scopeFn($query, $val, $op, $f);
                continue;
            }

            if (isset($columnDef["relations"]) && is_array($columnDef["relations"])) {
                $this->applyGroupedRelationsFilter($query, $f["field"], $columnDef["relations"], $op, $val);
                continue;
            }

            if (isset($columnDef["relation"]) && is_string($columnDef["relation"])) {
                if (!$query instanceof EloquentBuilder) {
                    throw new InvalidArgumentException("Relation filtering requires an Eloquent Builder query.");
                }
                $col = $columnDef["column"] ?? null;
                if (!is_string($col)) {
                    continue;
                }
                $query->whereHas($columnDef["relation"], function ($subQuery) use ($f, $col, $op, $val, $columnDef) {
                    $this->applyFieldFilter($subQuery, $f["field"], $col, $op, $val, $columnDef);
                });
                continue;
            }

            $column = $columnDef["column"] ?? null;
            if (!is_string($column)) {
                continue;
            }

            $this->applyFieldFilter($query, $f["field"], $column, $op, $val, $columnDef);
        }

        $sortedByStable = false;
        foreach ($state->sort as $s) {
            $columnDef = $definition->columns[$s["field"]] ?? null;
            if (!is_array($columnDef) || !($columnDef["sortable"] ?? false)) {
                continue;
            }
            $sortCol = $columnDef["sortColumn"] ?? ($columnDef["column"] ?? null);
            if (!is_string($sortCol)) {
                continue;
            }
            $query->orderBy($sortCol, $s["dir"]);
            if ($sortCol === $definition->stableOrderColumn) {
                $sortedByStable = true;
            }
        }
        if (!$sortedByStable) {
            $query->orderBy($definition->stableOrderColumn, "asc");
        }

        /** @var LengthAwarePaginator $paginator */
        $paginator = $query->paginate($state->size, ["*"], "page", $state->page);
        if ($paginator->total() > 0 && $paginator->currentPage() > $paginator->lastPage()) {
            /** @var LengthAwarePaginator $paginator */
            $paginator = $query->paginate($state->size, ["*"], "page", $paginator->lastPage());
        }

        return $paginator;
    }

    /**
     * Execute the pipeline and return presented array with data, meta, and paginator.
     *
     * @return array<string, mixed>
     */
    public function run(TableDefinition $definition, TableStateDTO $state): array
    {
        $paginator = $this->paginate($definition, $state);

        $result = [
            "data" => $paginator->items(),
            "meta" => [
                "current_page" => $paginator->currentPage(),
                "per_page" => $paginator->perPage(),
                "total" => $paginator->total(),
                "last_page" => $paginator->lastPage(),
                "from" => $paginator->firstItem() ?? 0,
                "to" => $paginator->lastItem() ?? 0,
            ],
            "paginator" => $paginator,
        ];

        if ($definition->choices !== []) {
            $result["choices"] = $definition->resolveChoices();
        }
        if ($definition->columnMeta !== []) {
            $result["columns"] = $definition->columnMeta;
        }

        return $result;
    }

    /**
     * @param list<array{column: string, relation?: string, type?: string, jalali?: bool, jalaliStorage?: bool}> $targets
     */
    private function applyGroupedRelationsFilter(
        EloquentBuilder|QueryBuilder $query,
        string $fieldName,
        array $targets,
        string $op,
        string $val
    ): void {
        if (!$query instanceof EloquentBuilder) {
            foreach ($targets as $target) {
                if (isset($target["relation"])) {
                    throw new InvalidArgumentException("Relation filtering requires an Eloquent Builder query.");
                }
            }
        }

        $query->where(function ($group) use ($targets, $fieldName, $op, $val) {
            $first = true;
            foreach ($targets as $target) {
                $col = $target["column"];
                $relation = $target["relation"] ?? null;
                if (is_string($relation) && $group instanceof EloquentBuilder) {
                    $method = $first ? "whereHas" : "orWhereHas";
                    $group->{$method}($relation, function ($subQuery) use ($fieldName, $col, $op, $val, $target) {
                        $this->applyFieldFilter($subQuery, $fieldName, $col, $op, $val, $target);
                    });
                } else {
                    $method = $first ? "where" : "orWhere";
                    $group->{$method}(function ($subQuery) use ($fieldName, $col, $op, $val, $target) {
                        $this->applyFieldFilter($subQuery, $fieldName, $col, $op, $val, $target);
                    });
                }
                $first = false;
            }
        });
    }

    /**
     * @param array<string, mixed> $columnDef
     */
    private function applyFieldFilter(
        EloquentBuilder|QueryBuilder $query,
        string $fieldName,
        string $column,
        string $op,
        string $value,
        array $columnDef
    ): void {
        if ($op === "is_null") {
            $query->whereNull($column);
            return;
        }
        if ($op === "is_not_null") {
            $query->whereNotNull($column);
            return;
        }

        $type = (string) ($columnDef["type"] ?? "");
        $isDateField =
            ($columnDef["jalali"] ?? false) === true ||
            in_array($type, ["date", "datetime", "jalali_date", "jalali_datetime"], true) ||
            in_array($op, ["date_range", "jalali_date_range"], true);

        if ($isDateField) {
            $this->applyDateOrRangeFilter($query, $fieldName, $column, $op, $value, $columnDef);
            return;
        }

        if ($op === "contains" || $op === "starts_with" || $op === "ends_with") {
            $this->applyLikeFilter($query, $column, $op, $value);
            return;
        }

        if ($op === "in" || $op === "not_in") {
            $items = array_values(array_filter(
                array_map(fn (string $v) => trim(JalaliDate::normalizeDigits($v)), explode(",", $value)),
                fn (string $v) => $v !== ""
            ));
            if ($items === []) {
                return;
            }
            if ($type === "boolean") {
                $items = array_map(fn (string $v) => $this->coerceBoolean($v), $items);
            }
            if ($op === "in") {
                $query->whereIn($column, $items);
            } else {
                $query->whereNotIn($column, $items);
            }
            return;
        }

        if ($op === "between") {
            $this->applyNumericOrLexBetween($query, $fieldName, $column, $value);
            return;
        }

        $scalar = JalaliDate::normalizeDigits($value);
        if ($type === "boolean") {
            $scalar = $this->coerceBoolean($scalar);
        }
        $query->where($column, $op, $scalar);
    }

    private function applyLikeFilter(
        EloquentBuilder|QueryBuilder $query,
        string $column,
        string $operator,
        string $value
    ): void {
        $normalized = JalaliDate::normalizeDigits($value);
        $escaped = str_replace(["\\", "%", "_"], ["\\\\", "\\%", "\\_"], $normalized);
        $pattern = match ($operator) {
            "starts_with" => $escaped . "%",
            "ends_with" => "%" . $escaped,
            default => "%" . $escaped . "%",
        };
        $driver = $this->resolveDriver($query);
        if ($driver === "pgsql") {
            $query->where($column, "ilike", $pattern);
            return;
        }
        if ($driver === "sqlite" && $escaped !== $normalized) {
            $wrapped = $query->getGrammar()->wrap($column);
            $query->whereRaw("{$wrapped} LIKE ? ESCAPE '\\'", [$pattern]);
            return;
        }
        $query->where($column, "like", $pattern);
    }

    private function applyNumericOrLexBetween(
        EloquentBuilder|QueryBuilder $query,
        string $fieldName,
        string $column,
        string $rawValue
    ): void {
        $normalized = JalaliDate::normalizeDigits(trim($rawValue));
        $sep = JalaliDate::RANGE_SEPARATOR;
        if (str_contains($normalized, $sep)) {
            $parts = array_map("trim", explode($sep, $normalized));
        } else {
            $parts = array_map("trim", explode(",", $normalized));
        }

        if (count($parts) > 2) {
            throw new InvalidFilterException("Malformed range for field [{$fieldName}].", $fieldName);
        }

        $min = $parts[0] ?? "";
        $max = $parts[1] ?? "";
        if ($min !== "" && $max !== "" && is_numeric($min) && is_numeric($max) && (float) $min > (float) $max) {
            throw new InvalidFilterException("Range minimum exceeds maximum for field [{$fieldName}].", $fieldName);
        }

        if ($min !== "") {
            $query->where($column, ">=", is_numeric($min) ? $min + 0 : $min);
        }
        if ($max !== "") {
            $query->where($column, "<=", is_numeric($max) ? $max + 0 : $max);
        }
    }

    /**
     * @param array<string, mixed> $columnDef
     */
    private function applyDateOrRangeFilter(
        EloquentBuilder|QueryBuilder $query,
        string $fieldName,
        string $column,
        string $op,
        string $rawValue,
        array $columnDef
    ): void {
        $normalized = JalaliDate::normalizeDigits(trim($rawValue));
        if ($normalized === "") {
            return;
        }

        $sep = JalaliDate::RANGE_SEPARATOR;
        $trimmedSep = trim($sep);
        $isExplicitRange =
            in_array($op, ["date_range", "jalali_date_range", "between"], true) ||
            str_contains($normalized, $sep) ||
            str_contains($normalized, $trimmedSep);

        $jalaliStorage = (bool) ($columnDef["jalaliStorage"] ?? false);

        if ($isExplicitRange) {
            if (str_contains($normalized, $sep)) {
                $parts = array_map("trim", explode($sep, $normalized));
            } elseif (str_contains($normalized, $trimmedSep)) {
                $parts = array_map("trim", explode($trimmedSep, $normalized));
            } else {
                $parts = array_map("trim", explode(",", $normalized));
            }

            if (count($parts) > 2) {
                throw new InvalidFilterException("Malformed date range for field [{$fieldName}].", $fieldName);
            }

            $rawFrom = ($parts[0] ?? "") !== "" ? $parts[0] : null;
            $rawTo = ($parts[1] ?? "") !== "" ? $parts[1] : null;

            $fromDate = $rawFrom !== null ? $this->resolveNormalizedDate($rawFrom, $fieldName, $jalaliStorage) : null;
            $toDate = $rawTo !== null ? $this->resolveNormalizedDate($rawTo, $fieldName, $jalaliStorage) : null;

            if ($fromDate !== null && $toDate !== null && $fromDate > $toDate) {
                throw new InvalidFilterException("Inverted date range for field [{$fieldName}].", $fieldName);
            }

            if ($jalaliStorage) {
                if ($fromDate !== null) {
                    $query->where($column, ">=", $fromDate);
                }
                if ($toDate !== null) {
                    $query->where($column, "<=", $toDate);
                }
                return;
            }

            if ($fromDate !== null) {
                $query->where($column, ">=", $fromDate);
            }
            if ($toDate !== null) {
                $query->where($column, "<", $this->nextIsoDay($toDate));
            }
            return;
        }

        $single = $this->resolveNormalizedDate($normalized, $fieldName, $jalaliStorage);
        if ($jalaliStorage) {
            $query->where($column, $op, $single);
            return;
        }

        $nextDay = $this->nextIsoDay($single);
        if ($op === "=") {
            $query->where($column, ">=", $single)->where($column, "<", $nextDay);
        } elseif ($op === "!=") {
            $query->where(function ($sub) use ($column, $single, $nextDay) {
                $sub->where($column, "<", $single)->orWhere($column, ">=", $nextDay);
            });
        } elseif ($op === ">") {
            $query->where($column, ">=", $nextDay);
        } elseif ($op === ">=") {
            $query->where($column, ">=", $single);
        } elseif ($op === "<=") {
            $query->where($column, "<", $nextDay);
        } elseif ($op === "<") {
            $query->where($column, "<", $single);
        }
    }

    private function resolveNormalizedDate(string $token, string $fieldName, bool $jalaliStorage): string
    {
        $clean = JalaliDate::normalizeDigits(trim($token));
        $parts = JalaliDate::parseParts($clean);
        if ($parts === null) {
            throw new InvalidFilterException("Invalid date value [{$token}] for field [{$fieldName}].", $fieldName);
        }

        if ($parts["year"] < 1700) {
            $greg = JalaliDate::toGregorian($clean);
            if ($greg === null) {
                throw new InvalidFilterException("Invalid Jalali date [{$token}] for field [{$fieldName}].", $fieldName);
            }
            return $jalaliStorage ? (JalaliDate::canonicalJalali($clean) ?? $clean) : $greg;
        }

        if (!checkdate($parts["month"], $parts["day"], $parts["year"])) {
            throw new InvalidFilterException("Invalid Gregorian date [{$token}] for field [{$fieldName}].", $fieldName);
        }
        $iso = sprintf("%04d-%02d-%02d", $parts["year"], $parts["month"], $parts["day"]);
        if ($jalaliStorage) {
            return JalaliDate::toJalali($iso) ?? $iso;
        }
        return $iso;
    }

    private function nextIsoDay(string $isoDate): string
    {
        $ts = strtotime($isoDate . " UTC +1 day");
        return gmdate("Y-m-d", $ts !== false ? $ts : time());
    }

    private function coerceBoolean(string $value): bool
    {
        $lower = strtolower(trim($value));
        return in_array($lower, ["1", "true", "yes", "on"], true);
    }

    private function resolveDriver(EloquentBuilder|QueryBuilder $query): string
    {
        try {
            $conn = $query instanceof EloquentBuilder
                ? $query->getQuery()->getConnection()
                : $query->getConnection();
            return (string) $conn->getDriverName();
        } catch (\Throwable) {
            return "mysql";
        }
    }
}
