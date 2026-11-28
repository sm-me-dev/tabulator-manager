<?php

namespace TabulatorManager\Laravel;

use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\Validator;
use InvalidArgumentException;

/**
 * Safely dispatches allowlisted inline edits and row actions against Eloquent models.
 *
 * Never trusts client-supplied attribute names or arbitrary controller actions:
 * every field edit or action must be explicitly declared in `TableDefinition::$editable`
 * or `TableDefinition::$actions`.
 */
final class MutationHandler
{
    /**
     * Validate, authorize, and persist an allowlisted inline field update.
     *
     * @throws AuthorizationException
     * @throws \Illuminate\Validation\ValidationException
     */
    public function handleInlineEdit(
        TableDefinition $definition,
        Model $record,
        string $field,
        mixed $value,
        mixed $actor = null
    ): Model {
        if (!isset($definition->editable[$field])) {
            throw new InvalidArgumentException("Field [{$field}] is not configured as editable.");
        }

        $config = $definition->editable[$field];
        if (isset($config["authorize"]) && ($config["authorize"])($actor, $record, $field, $value) === false) {
            throw new AuthorizationException("Not authorized to edit field [{$field}].");
        }

        $validatedValue = $value;
        if (isset($config["rules"])) {
            $validated = Validator::make([$field => $value], [$field => $config["rules"]])->validate();
            $validatedValue = $validated[$field] ?? null;
        }

        if (isset($config["handler"])) {
            $result = ($config["handler"])($record, $validatedValue, $actor);
            return $result instanceof Model ? $result : $record->fresh() ?? $record;
        }

        $column = $config["column"] ?? $field;
        TableDefinition::assertIdentifier($column);
        $record->setAttribute($column, $validatedValue);
        $record->save();

        return $record->fresh() ?? $record;
    }

    /**
     * Validate, authorize, and execute an allowlisted action (toggle, delete, popup action, etc.).
     *
     * @param array<string, mixed> $payload
     * @throws AuthorizationException
     * @throws \Illuminate\Validation\ValidationException
     */
    public function handleAction(
        TableDefinition $definition,
        Model $record,
        string $actionName,
        array $payload = [],
        mixed $actor = null
    ): mixed {
        if (!isset($definition->actions[$actionName])) {
            throw new InvalidArgumentException("Action [{$actionName}] is not allowlisted.");
        }

        $config = $definition->actions[$actionName];
        if ($config instanceof \Closure) {
            return $config($record, $payload, $actor);
        }

        if (isset($config["authorize"]) && ($config["authorize"])($actor, $record, $payload) === false) {
            throw new AuthorizationException("Not authorized to execute action [{$actionName}].");
        }

        $validated = $payload;
        if (isset($config["rules"]) && is_array($config["rules"])) {
            $validated = Validator::make($payload, $config["rules"])->validate();
        }

        return ($config["handler"])($record, $validated, $actor);
    }
}
