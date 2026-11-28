<?php

namespace TabulatorManager\Laravel;

use Closure;
use InvalidArgumentException;

final class TableDefinition
{
    /**
     * @param callable $queryFactory
     * @param array<string, array{
     *   column?: string,
     *   sortColumn?: string,
     *   sortable?: bool,
     *   operators?: list<string>,
     *   type?: string,
     *   relation?: string,
     *   relations?: list<array{column: string, relation?: string, type?: string, jalali?: bool, jalaliStorage?: bool}>,
     *   scope?: string,
     *   jalali?: bool,
     *   jalaliStorage?: bool
     * }> $columns
     * @param list<string>|array<string|int, string|Closure> $with
     * @param array<string, Closure> $scopes
     * @param array<string, array<int, array<string, mixed>>|Closure> $choices
     * @param array<string, array{column?: string, rules?: array<int|string, mixed>|string, authorize?: Closure, handler?: Closure}> $editable
     * @param array<string, Closure|array{handler: Closure, authorize?: Closure, rules?: array<string, mixed>}> $actions
     * @param list<array<string, mixed>> $columnMeta
     */
    public function __construct(
        public Closure $queryFactory,
        public readonly array $columns,
        public readonly string $stableOrderColumn,
        public readonly int $defaultPageSize = 20,
        public readonly int $maxPageSize = 100,
        public readonly ?string $tableId = null,
        public readonly array $with = [],
        public readonly array $scopes = [],
        public readonly array $choices = [],
        public readonly array $editable = [],
        public readonly array $actions = [],
        public readonly array $columnMeta = [],
    ) {
        $this->queryFactory = Closure::fromCallable($queryFactory);
        if ($defaultPageSize < 1 || $maxPageSize < $defaultPageSize) {
            throw new InvalidArgumentException("Invalid page-size limits.");
        }

        foreach ($columns as $name => $definition) {
            if (!is_string($name) || !is_array($definition)) {
                throw new InvalidArgumentException("Each field needs a physical column.");
            }
            $hasColumn = isset($definition["column"]) && is_string($definition["column"]);
            $hasScope = isset($definition["scope"]) && is_string($definition["scope"]);
            $hasRelations = isset($definition["relations"]) && is_array($definition["relations"]) && $definition["relations"] !== [];
            if (!$hasColumn && !$hasScope && !$hasRelations) {
                throw new InvalidArgumentException("Each field needs a physical column.");
            }
            if ($hasColumn) {
                self::assertIdentifier($definition["column"]);
            }
            if (isset($definition["sortColumn"]) && is_string($definition["sortColumn"])) {
                self::assertIdentifier($definition["sortColumn"]);
            }
            if (isset($definition["relation"]) && is_string($definition["relation"])) {
                self::assertIdentifier($definition["relation"]);
            }
            if ($hasRelations) {
                foreach ($definition["relations"] as $target) {
                    if (!is_array($target) || !isset($target["column"]) || !is_string($target["column"])) {
                        throw new InvalidArgumentException("Each relation filter target requires a column.");
                    }
                    self::assertIdentifier($target["column"]);
                    if (isset($target["relation"]) && is_string($target["relation"])) {
                        self::assertIdentifier($target["relation"]);
                    }
                }
            }
            if ($hasScope) {
                self::assertIdentifier($definition["scope"]);
            }
        }

        self::assertIdentifier($stableOrderColumn);

        foreach ($with as $key => $rel) {
            $relName = is_string($key) ? $key : $rel;
            if (!is_string($relName)) {
                throw new InvalidArgumentException("Invalid eager-load relation definition.");
            }
            self::assertRelationEagerLoad($relName);
        }

        foreach ($scopes as $scopeName => $fn) {
            if (!is_string($scopeName) || !$fn instanceof Closure) {
                throw new InvalidArgumentException("Each registered scope must map a name to a Closure.");
            }
            self::assertIdentifier($scopeName);
        }

        foreach ($editable as $field => $cfg) {
            if (!is_string($field) || !is_array($cfg)) {
                throw new InvalidArgumentException("Invalid editable field configuration.");
            }
            self::assertIdentifier($cfg["column"] ?? $field);
        }

        foreach ($actions as $actionName => $cfg) {
            if (!is_string($actionName)) {
                throw new InvalidArgumentException("Invalid action name.");
            }
            self::assertIdentifier($actionName);
            $valid = $cfg instanceof Closure || (is_array($cfg) && isset($cfg["handler"]) && $cfg["handler"] instanceof Closure);
            if (!$valid) {
                throw new InvalidArgumentException("Each action must define a Closure handler.");
            }
        }
    }

    /**
     * @param list<string>|array<string|int, string|Closure> $with
     */
    public function withRelations(array $with): self
    {
        return new self(
            $this->queryFactory,
            $this->columns,
            $this->stableOrderColumn,
            $this->defaultPageSize,
            $this->maxPageSize,
            $this->tableId,
            $with,
            $this->scopes,
            $this->choices,
            $this->editable,
            $this->actions,
            $this->columnMeta,
        );
    }

    /**
     * @param array<string, Closure> $scopes
     */
    public function withScopes(array $scopes): self
    {
        return new self(
            $this->queryFactory,
            $this->columns,
            $this->stableOrderColumn,
            $this->defaultPageSize,
            $this->maxPageSize,
            $this->tableId,
            $this->with,
            $scopes,
            $this->choices,
            $this->editable,
            $this->actions,
            $this->columnMeta,
        );
    }

    /**
     * @param array<string, array<int, array<string, mixed>>|Closure> $choices
     */
    public function withChoices(array $choices): self
    {
        return new self(
            $this->queryFactory,
            $this->columns,
            $this->stableOrderColumn,
            $this->defaultPageSize,
            $this->maxPageSize,
            $this->tableId,
            $this->with,
            $this->scopes,
            $choices,
            $this->editable,
            $this->actions,
            $this->columnMeta,
        );
    }

    /**
     * @param array<string, array{column?: string, rules?: array<int|string, mixed>|string, authorize?: Closure, handler?: Closure}> $editable
     */
    public function withEditable(array $editable): self
    {
        return new self(
            $this->queryFactory,
            $this->columns,
            $this->stableOrderColumn,
            $this->defaultPageSize,
            $this->maxPageSize,
            $this->tableId,
            $this->with,
            $this->scopes,
            $this->choices,
            $editable,
            $this->actions,
            $this->columnMeta,
        );
    }

    /**
     * @param array<string, Closure|array{handler: Closure, authorize?: Closure, rules?: array<string, mixed>}> $actions
     */
    public function withActions(array $actions): self
    {
        return new self(
            $this->queryFactory,
            $this->columns,
            $this->stableOrderColumn,
            $this->defaultPageSize,
            $this->maxPageSize,
            $this->tableId,
            $this->with,
            $this->scopes,
            $this->choices,
            $this->editable,
            $actions,
            $this->columnMeta,
        );
    }

    /**
     * @param list<array<string, mixed>> $columnMeta
     */
    public function withColumnMeta(array $columnMeta): self
    {
        return new self(
            $this->queryFactory,
            $this->columns,
            $this->stableOrderColumn,
            $this->defaultPageSize,
            $this->maxPageSize,
            $this->tableId,
            $this->with,
            $this->scopes,
            $this->choices,
            $this->editable,
            $this->actions,
            $columnMeta,
        );
    }

    /**
     * @return array<string, array<int, array<string, mixed>>>
     */
    public function resolveChoices(): array
    {
        $resolved = [];
        foreach ($this->choices as $field => $provider) {
            $resolved[$field] = $provider instanceof Closure ? (array) $provider() : (array) $provider;
        }
        return $resolved;
    }

    public static function assertIdentifier(string $value): void
    {
        if (!preg_match('/^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/', $value)) {
            throw new InvalidArgumentException("Unsafe database identifier.");
        }
    }

    public static function assertRelationEagerLoad(string $value): void
    {
        if (!preg_match('/^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*(:[A-Za-z0-9_,]+)?$/', $value)) {
            throw new InvalidArgumentException("Unsafe eager-load relation.");
        }
    }
}
