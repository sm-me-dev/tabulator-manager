<?php

use TabulatorManager\Laravel\RequestParser;
use TabulatorManager\Laravel\TableDefinition;

uses(\Tests\TestCase::class);

it('verifies shared JSON fixtures match PHP TableStateParser identically', function () {
    $candidates = [
        __DIR__ . '/../../../../fixtures/contracts/table-state-contract.json',
        __DIR__ . '/../Fixtures/table-state-contract.json',
    ];

    $fixturePath = null;
    foreach ($candidates as $path) {
        if (is_file($path)) {
            $fixturePath = $path;
            break;
        }
    }

    expect($fixturePath)->not->toBeNull('Shared contract fixture file must exist.');
    $fixturesJson = file_get_contents((string) $fixturePath);
    $fixtures = json_decode((string) $fixturesJson, true);

    $usersDefinition = new TableDefinition(
        fn () => null,
        [
            'title' => ['column' => 'title', 'sortable' => true, 'operators' => ['contains', '=']],
            'score' => ['column' => 'score', 'sortable' => true, 'operators' => ['>=', '<=', '=', '!=']],
            'status' => ['column' => 'status', 'sortable' => true, 'operators' => ['=', 'in', 'not_in']],
            'price' => ['column' => 'price', 'sortable' => true, 'operators' => ['between', '>=', '<=', '=']],
            'created_at' => ['column' => 'created_at', 'sortable' => true, 'operators' => ['asc', 'desc', '=', 'jalali_date_range']],
        ],
        'id',
        defaultPageSize: 20,
        maxPageSize: 100,
        tableId: 'users'
    );

    $ordersDefinition = new TableDefinition(
        fn () => null,
        [
            'order_date' => ['column' => 'order_date', 'sortable' => true, 'operators' => ['=', 'jalali_date_range', 'date_range']],
            'total' => ['column' => 'total', 'sortable' => true, 'operators' => ['>=', '<=', '=', 'between']],
        ],
        'id',
        defaultPageSize: 20,
        maxPageSize: 100,
        tableId: 'orders'
    );

    $parser = new RequestParser();

    foreach ($fixtures as $fixture) {
        $parsedQuery = [];
        if (!empty($fixture['queryString'])) {
            $queryStringOnly = explode('#', $fixture['queryString'])[0];
            parse_str($queryStringOnly, $parsedQuery);
        }

        $definition = $fixture['tableId'] === 'orders' ? $ordersDefinition : $usersDefinition;
        $state = $parser->parseFromQuery($parsedQuery, $definition, $fixture['tableId']);

        $expected = $fixture['expectedState'];

        expect($state->page)->toBe($expected['page'], "Failed page on {$fixture['name']}");
        expect($state->size)->toBe($expected['size'], "Failed size on {$fixture['name']}");
        expect($state->sort)->toBe($expected['sort'], "Failed sort on {$fixture['name']}");
        expect($state->filters)->toBe($expected['filters'], "Failed filters on {$fixture['name']}");
    }
});
