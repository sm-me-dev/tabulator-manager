<?php

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Schema;
use TabulatorManager\Laravel\BladePresenter;
use TabulatorManager\Laravel\InertiaPresenter;
use TabulatorManager\Laravel\InvalidFilterException;
use TabulatorManager\Laravel\JsonPresenter;
use TabulatorManager\Laravel\RequestParser;
use TabulatorManager\Laravel\TableDefinition;
use TabulatorManager\Laravel\TableQueryPipeline;
use TabulatorManager\Laravel\TableStateDTO;

uses(\Tests\TestCase::class);

final class PipelineCustomer extends Model
{
    protected $table = 'pipeline_customers';
    public $timestamps = false;
    protected $guarded = [];
}

final class PipelineOrder extends Model
{
    protected $table = 'pipeline_orders';
    public $timestamps = false;
    protected $guarded = [];

    public function customer(): BelongsTo
    {
        return $this->belongsTo(PipelineCustomer::class, 'customer_id');
    }
}

function setupPipelineSchema(): void
{
    $schema = Schema::connection('testbench');
    $schema->dropIfExists('pipeline_orders');
    $schema->dropIfExists('pipeline_customers');

    $schema->create('pipeline_customers', function ($table) {
        $table->increments('id');
        $table->string('name');
        $table->string('tier');
    });

    $schema->create('pipeline_orders', function ($table) {
        $table->increments('id');
        $table->integer('customer_id');
        $table->string('title');
        $table->string('status');
        $table->integer('amount');
        $table->boolean('is_paid')->default(false);
        $table->string('note')->nullable();
        $table->string('ordered_at');
    });

    $c1 = PipelineCustomer::query()->create(['name' => 'زهرا رضایی', 'tier' => 'gold']);
    $c2 = PipelineCustomer::query()->create(['name' => 'Ali 100% Pro', 'tier' => 'silver']);
    $c3 = PipelineCustomer::query()->create(['name' => 'Reza_Dev', 'tier' => 'gold']);

    PipelineOrder::query()->insert([
        [
            'customer_id' => $c1->id,
            'title' => 'سفارش 100% اول',
            'status' => 'paid',
            'amount' => 0,
            'is_paid' => 1,
            'note' => null,
            'ordered_at' => '2024-03-20 09:00:00', // 1403/01/01
        ],
        [
            'customer_id' => $c2->id,
            'title' => 'Report_v2',
            'status' => 'paid',
            'amount' => 500,
            'is_paid' => 1,
            'note' => 'urgent',
            'ordered_at' => '2024-11-05 14:30:00', // 1403/08/15
        ],
        [
            'customer_id' => $c3->id,
            'title' => 'Hardware Box',
            'status' => 'paid',
            'amount' => 1200,
            'is_paid' => 0,
            'note' => 'normal',
            'ordered_at' => '2025-03-20 23:45:00', // 1403/12/30 (leap day)
        ],
        [
            'customer_id' => $c1->id,
            'title' => 'Addon Pack',
            'status' => 'cancelled',
            'amount' => 250,
            'is_paid' => 0,
            'note' => null,
            'ordered_at' => '2025-03-21 10:00:00', // 1404/01/01
        ],
    ]);
}

it('supports relation whereHas, grouped OR, scopes, eager loading, zero values, null checks, in/not_in, between, and LIKE escaping', function () {
    setupPipelineSchema();

    $def = (new TableDefinition(
        fn () => PipelineOrder::query(),
        [
            'title' => ['column' => 'title', 'sortable' => true, 'operators' => ['contains', 'starts_with', 'ends_with', '=']],
            'status' => ['column' => 'status', 'sortable' => true, 'operators' => ['in', 'not_in', '=']],
            'amount' => ['column' => 'amount', 'sortable' => true, 'operators' => ['=', 'between', '>=', '<=']],
            'is_paid' => ['column' => 'is_paid', 'type' => 'boolean', 'operators' => ['=']],
            'note' => ['column' => 'note', 'operators' => ['is_null', 'is_not_null']],
            'customer_name' => ['relation' => 'customer', 'column' => 'name', 'operators' => ['contains', '=']],
            'search' => [
                'relations' => [
                    ['column' => 'title'],
                    ['relation' => 'customer', 'column' => 'name'],
                ],
                'operators' => ['contains'],
            ],
            'min_tier' => ['scope' => 'byTier', 'operators' => ['=']],
        ],
        'id'
    ))
        ->withRelations(['customer'])
        ->withScopes([
            'byTier' => fn ($q, $val) => $q->whereHas('customer', fn ($sub) => $sub->where('tier', '=', $val)),
        ]);

    $parser = new RequestParser();
    $pipeline = new TableQueryPipeline();

    // 1. Eager loading + relation filter
    $relState = $parser->parseFromQuery([
        'tm' => ['filters' => [['field' => 'customer_name', 'operator' => 'contains', 'value' => '100%']]],
    ], $def);
    $relResult = $pipeline->run($def, $relState);
    expect($relResult['meta']['total'])->toBe(1);
    expect($relResult['data'][0]->relationLoaded('customer'))->toBeTrue();
    expect($relResult['data'][0]->title)->toBe('Report_v2');

    // 2. SQLite escaped LIKE underscores & percents must not match unrelated titles
    $pctState = $parser->parseFromQuery([
        'tm' => ['filters' => [['field' => 'title', 'operator' => 'contains', 'value' => '100%']]],
    ], $def);
    $pctRes = $pipeline->run($def, $pctState);
    expect(array_column($pctRes['data'], 'title'))->toBe(['سفارش 100% اول']);

    $underState = $parser->parseFromQuery([
        'tm' => ['filters' => [['field' => 'title', 'operator' => 'contains', 'value' => 'Report_v2']]],
    ], $def);
    $underRes = $pipeline->run($def, $underState);
    expect(array_column($underRes['data'], 'title'))->toBe(['Report_v2']);

    // 3. Grouped OR across title and customer.name ("زهرا" matches customer 1 -> 2 orders)
    $groupState = $parser->parseFromQuery([
        'tm' => ['filters' => [['field' => 'search', 'operator' => 'contains', 'value' => 'زهرا']]],
    ], $def);
    $groupRes = $pipeline->run($def, $groupState);
    expect($groupRes['meta']['total'])->toBe(2);

    // 4. Scalar "0" preserved
    $zeroState = $parser->parseFromQuery([
        'tm' => ['filters' => [['field' => 'amount', 'operator' => '=', 'value' => '0']]],
    ], $def);
    expect($zeroState->filters)->toHaveCount(1);
    $zeroRes = $pipeline->run($def, $zeroState);
    expect($zeroRes['meta']['total'])->toBe(1);
    expect($zeroRes['data'][0]->amount)->toBe(0);

    // 5. between (open-ended and closed) + in/not_in + is_null + boolean + scope
    $betweenState = $parser->parseFromQuery([
        'tm' => ['filters' => [
            ['field' => 'amount', 'operator' => 'between', 'value' => '250, 600'],
            ['field' => 'status', 'operator' => 'in', 'value' => 'paid,cancelled'],
            ['field' => 'min_tier', 'operator' => '=', 'value' => 'gold'],
        ]],
    ], $def);
    $betweenRes = $pipeline->run($def, $betweenState);
    expect(array_column($betweenRes['data'], 'title'))->toBe(['Addon Pack']);

    $nullState = $parser->parseFromQuery([
        'tm' => ['filters' => [['field' => 'note', 'operator' => 'is_null']]],
    ], $def);
    expect($pipeline->run($def, $nullState)['meta']['total'])->toBe(2);

    $boolState = $parser->parseFromQuery([
        'tm' => ['filters' => [['field' => 'is_paid', 'operator' => '=', 'value' => 'false']]],
    ], $def);
    expect($pipeline->run($def, $boolState)['meta']['total'])->toBe(2);
});

it('filters Jalali date ranges including leap-year Esfand, timestamp end-of-day, and rejects invalid/inverted ranges', function () {
    setupPipelineSchema();

    $def = new TableDefinition(
        fn () => PipelineOrder::query(),
        [
            'ordered_at' => [
                'column' => 'ordered_at',
                'type' => 'jalali_datetime',
                'sortable' => true,
                'operators' => ['=', '>=', '<=', 'jalali_date_range', 'date_range'],
            ],
        ],
        'id'
    );

    $pipeline = new TableQueryPipeline();

    // Range spanning 1403/01/01 through 1403/12/30 with Persian digits must include 23:45:00 on 2025-03-20 and exclude 1404/01/01!
    $res = $pipeline->run($def, new TableStateDTO(1, 10, [], [
        ['field' => 'ordered_at', 'operator' => '=', 'value' => '۱۴۰۳/۰۱/۰۱ تا ۱۴۰۳/۱۲/۳۰'],
    ]));
    expect(array_column($res['data'], 'id'))->toBe([1, 2, 3]);

    // Single Jalali date '=' matches full timestamp day (2024-11-05 14:30:00)
    $singleDay = $pipeline->run($def, new TableStateDTO(1, 10, [], [
        ['field' => 'ordered_at', 'operator' => '=', 'value' => '1403/08/15'],
    ]));
    expect(array_column($singleDay['data'], 'id'))->toBe([2]);

    // Open-start range " تا ۱۴۰۳/۰۸/۱۵"
    $openStart = $pipeline->run($def, new TableStateDTO(1, 10, [], [
        ['field' => 'ordered_at', 'operator' => 'jalali_date_range', 'value' => ' تا ۱۴۰۳/۰۸/۱۵'],
    ]));
    expect(array_column($openStart['data'], 'id'))->toBe([1, 2]);

    // Inverted range throws InvalidFilterException (render() -> 422)
    try {
        $pipeline->run($def, new TableStateDTO(1, 10, [], [
            ['field' => 'ordered_at', 'operator' => 'jalali_date_range', 'value' => '1403/09/01 تا 1403/08/01'],
        ]));
        expect()->fail('Expected InvalidFilterException');
    } catch (InvalidFilterException $ex) {
        /** @var JsonResponse $json */
        $json = $ex->render();
        expect($json->getStatusCode())->toBe(422);
    }
});

it('always appends stableOrderColumn tie-breaker when sorting non-unique columns and clamps out-of-range page', function () {
    setupPipelineSchema();

    $def = (new TableDefinition(
        fn () => PipelineOrder::query(),
        [
            'status' => ['column' => 'status', 'sortable' => true, 'operators' => ['=']],
        ],
        'id'
    ))->withChoices([
        'status' => [['id' => 'paid', 'title' => 'پرداخت‌شده'], ['id' => 'cancelled', 'title' => 'لغو']],
    ])->withColumnMeta([
        ['title' => 'عنوان', 'field' => 'title'],
    ]);

    $pipeline = new TableQueryPipeline();

    // Sort descending by status: paid > cancelled; rows 1, 2, 3 all have status='paid' -> deterministic tie-breaker id asc [1, 2, 3] then 4
    $sorted = $pipeline->run($def, new TableStateDTO(1, 10, [['field' => 'status', 'dir' => 'desc']], []));
    expect(array_column($sorted['data'], 'id'))->toBe([1, 2, 3, 4]);
    expect($sorted['meta']['from'])->toBe(1);
    expect($sorted['meta']['to'])->toBe(4);
    expect($sorted)->toHaveKeys(['choices', 'columns']);

    // Out-of-range page 5 with per_page=2 clamps to page 2 (rows 3, 4)
    $clamped = $pipeline->run($def, new TableStateDTO(5, 2, [], []));
    expect($clamped['meta']['current_page'])->toBe(2);
    expect(array_column($clamped['data'], 'id'))->toBe([3, 4]);

    // Presenters forward optional choices & columns cleanly
    $json = json_decode((new JsonPresenter())->present($sorted)->getContent(), true);
    expect($json)->toHaveKeys(['data', 'meta', 'choices', 'columns']);
    $inertia = (new InertiaPresenter())->present('orders/index', $sorted);
    expect($inertia->data('table'))->toHaveKeys(['data', 'meta', 'choices', 'columns']);
    expect((new BladePresenter())->present($sorted))->toHaveKeys(['data', 'meta', 'choices', 'columns']);
});
