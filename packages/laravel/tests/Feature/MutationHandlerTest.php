<?php

use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\Schema;
use Illuminate\Validation\ValidationException;
use TabulatorManager\Laravel\MutationHandler;
use TabulatorManager\Laravel\TableDefinition;

uses(\Tests\TestCase::class);

final class EditableOrderModel extends Model
{
    protected $table = 'editable_orders';
    public $timestamps = false;
    protected $guarded = [];
}

function setupEditableOrdersTable(): void
{
    Schema::connection('testbench')->dropIfExists('editable_orders');
    Schema::connection('testbench')->create('editable_orders', function ($table) {
        $table->increments('id');
        $table->string('title');
        $table->integer('amount')->default(100);
        $table->boolean('is_vip')->default(false);
        $table->string('status')->default('pending');
        $table->boolean('locked')->default(false);
    });
}

it('executes allowlisted inline edits with validation and authorization while blocking arbitrary fields', function () {
    setupEditableOrdersTable();
    $row = EditableOrderModel::query()->create([
        'title' => 'Initial Title',
        'amount' => 150,
        'is_vip' => false,
        'status' => 'pending',
        'locked' => false,
    ]);

    $def = (new TableDefinition(
        fn () => EditableOrderModel::query(),
        ['title' => ['column' => 'title', 'operators' => ['=']]],
        'id'
    ))->withEditable([
        'display_title' => [
            'column' => 'title',
            'rules' => ['required', 'string', 'min:3'],
            'authorize' => fn ($actor, EditableOrderModel $record) => !$record->locked,
        ],
        'amount' => [
            'column' => 'amount',
            'rules' => ['required', 'integer', 'min:10'],
        ],
    ]);

    $handler = new MutationHandler();

    // Valid allowlisted edit mapped to physical column
    $updated = $handler->handleInlineEdit($def, $row, 'display_title', 'Approved Order');
    expect($updated->title)->toBe('Approved Order');
    expect(EditableOrderModel::query()->find($row->id)?->title)->toBe('Approved Order');

    // Rejects arbitrary / non-allowlisted field
    expect(fn () => $handler->handleInlineEdit($def, $row, 'is_vip', true))
        ->toThrow(\InvalidArgumentException::class);

    // Rejects validation failure
    expect(fn () => $handler->handleInlineEdit($def, $row, 'amount', 5))
        ->toThrow(ValidationException::class);

    // Rejects unauthorized edit
    $row->locked = true;
    $row->save();
    expect(fn () => $handler->handleInlineEdit($def, $row, 'display_title', 'Blocked Edit'))
        ->toThrow(AuthorizationException::class);
    expect(EditableOrderModel::query()->find($row->id)?->title)->toBe('Approved Order');
});

it('executes allowlisted toggle and delete actions while rejecting unknown or unauthorized actions', function () {
    setupEditableOrdersTable();
    $row = EditableOrderModel::query()->create([
        'title' => 'Action Target',
        'status' => 'pending',
        'locked' => false,
    ]);

    $def = (new TableDefinition(
        fn () => EditableOrderModel::query(),
        ['title' => ['column' => 'title', 'operators' => ['=']]],
        'id'
    ))->withActions([
        'toggle_status' => [
            'rules' => ['status' => ['required', 'in:pending,approved,rejected']],
            'authorize' => fn ($actor, EditableOrderModel $rec) => ($actor['role'] ?? '') === 'admin',
            'handler' => function (EditableOrderModel $rec, array $data) {
                $rec->status = $data['status'];
                $rec->save();
                return $rec->fresh();
            },
        ],
        'soft_remove' => fn (EditableOrderModel $rec) => $rec->delete(),
    ]);

    $handler = new MutationHandler();

    // Unauthorized actor blocked
    expect(fn () => $handler->handleAction($def, $row, 'toggle_status', ['status' => 'approved'], ['role' => 'viewer']))
        ->toThrow(AuthorizationException::class);

    // Invalid payload rejected
    expect(fn () => $handler->handleAction($def, $row, 'toggle_status', ['status' => 'arbitrary'], ['role' => 'admin']))
        ->toThrow(ValidationException::class);

    // Unknown action blocked
    expect(fn () => $handler->handleAction($def, $row, 'drop_database', [], ['role' => 'admin']))
        ->toThrow(\InvalidArgumentException::class);

    // Authorized action succeeds and persists
    $res = $handler->handleAction($def, $row, 'toggle_status', ['status' => 'approved'], ['role' => 'admin']);
    expect($res->status)->toBe('approved');
    expect(EditableOrderModel::query()->find($row->id)?->status)->toBe('approved');

    // Direct closure delete action
    $handler->handleAction($def, $row, 'soft_remove');
    expect(EditableOrderModel::query()->find($row->id))->toBeNull();
});
