<?php

use App\Demo\TableDefinitions;
use App\Models\OrderRecord;
use App\Models\UserRecord;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use TabulatorManager\Laravel\JsonPresenter;
use TabulatorManager\Laravel\MutationHandler;
use TabulatorManager\Laravel\RequestParser;
use TabulatorManager\Laravel\TableQueryPipeline;

Route::get('/health', function () {
    return response()->json([
        'status' => 'ok',
        'service' => 'tabulator-manager-api',
        'timestamp' => now()->toIso8601String(),
        'database' => DB::getDriverName(),
        'seeded' => [
            'users' => UserRecord::query()->count(),
            'orders' => OrderRecord::query()->count(),
        ],
    ]);
});

Route::post('/demo/reset', function () {
    DatabaseSeeder::seedFresh();

    return response()->json([
        'status' => 'reset',
        'users' => UserRecord::query()->count(),
        'orders' => OrderRecord::query()->count(),
    ]);
});

Route::get('/fail-test', function (Request $request) {
    $mode = (string) $request->query('mode', 'fail500');
    $attempt = (int) $request->query('attempt', 1);

    if ($mode === 'recover' && $attempt >= 2) {
        return response()->json([
            'status' => 'recovered',
            'attempt' => $attempt,
            'data' => [
                ['id' => 1, 'title' => 'Recovered after transient failure', 'status' => 'ok'],
            ],
            'meta' => ['current_page' => 1, 'per_page' => 10, 'total' => 1, 'last_page' => 1],
        ]);
    }

    if ($mode === 'fail422') {
        return response()->json([
            'message' => 'Validation error simulated from backend.',
            'errors' => ['score' => ['مقدار بازه نامعتبر است.']],
        ], 422);
    }

    if ($mode === 'fail403') {
        return response()->json([
            'message' => 'Unauthorized demo action.',
        ], 403);
    }

    return response()->json([
        'message' => 'Simulated server error (500). Click Retry to recover.',
    ], 500);
});

Route::get('/users', function (Request $request, RequestParser $parser, TableQueryPipeline $pipeline, JsonPresenter $presenter) {
    $definition = TableDefinitions::users();
    $state = $parser->parseFromRequest($request, $definition, 'users');

    return $presenter->present($pipeline->run($definition, $state));
});

Route::patch('/users/{id}', function (int $id, Request $request, MutationHandler $handler) {
    $user = UserRecord::query()->findOrFail($id);
    $field = (string) $request->input('field', '');
    $value = $request->input('value');
    $updated = $handler->handleInlineEdit(TableDefinitions::users(), $user, $field, $value);

    return response()->json(['data' => $updated]);
});

Route::post('/users/{id}/toggle', function (int $id, Request $request, MutationHandler $handler) {
    $user = UserRecord::query()->findOrFail($id);
    $action = (string) $request->input('action', 'toggle_status');
    $updated = $handler->handleAction(TableDefinitions::users(), $user, $action, $request->all());

    return response()->json(['data' => $updated]);
});

Route::delete('/users/{id}', function (int $id, MutationHandler $handler) {
    $user = UserRecord::query()->findOrFail($id);
    $res = $handler->handleAction(TableDefinitions::users(), $user, 'delete');

    return response()->json($res);
});

Route::get('/orders', function (Request $request, RequestParser $parser, TableQueryPipeline $pipeline, JsonPresenter $presenter) {
    $definition = TableDefinitions::orders();
    $state = $parser->parseFromRequest($request, $definition, 'orders');

    return $presenter->present($pipeline->run($definition, $state));
});

Route::get('/orders/{id}/items', function (int $id, Request $request, RequestParser $parser, TableQueryPipeline $pipeline, JsonPresenter $presenter) {
    OrderRecord::query()->findOrFail($id);
    $definition = TableDefinitions::orderItems($id);
    $state = $parser->parseFromRequest($request, $definition, "order_items_{$id}");

    return $presenter->present($pipeline->run($definition, $state));
});

Route::patch('/orders/{id}', function (int $id, Request $request, MutationHandler $handler) {
    $order = OrderRecord::query()->findOrFail($id);
    $field = (string) $request->input('field', '');
    $value = $request->input('value');
    $updated = $handler->handleInlineEdit(TableDefinitions::orders(), $order, $field, $value);

    return response()->json(['data' => $updated->load('user:id,name,email,role')]);
});

Route::post('/orders/{id}/toggle', function (int $id, Request $request, MutationHandler $handler) {
    $order = OrderRecord::query()->findOrFail($id);
    $action = (string) $request->input('action', 'toggle_urgent');
    $updated = $handler->handleAction(TableDefinitions::orders(), $order, $action, $request->all());

    return response()->json(['data' => $updated]);
});

Route::post('/orders/{id}/action', function (int $id, Request $request, MutationHandler $handler) {
    $order = OrderRecord::query()->findOrFail($id);
    $action = (string) $request->input('action', '');
    $result = $handler->handleAction(TableDefinitions::orders(), $order, $action, $request->all());

    return response()->json(['data' => $result]);
});

Route::delete('/orders/{id}', function (int $id, MutationHandler $handler) {
    $order = OrderRecord::query()->findOrFail($id);
    $res = $handler->handleAction(TableDefinitions::orders(), $order, 'delete');

    return response()->json($res);
});
