<?php

namespace App\Demo;

use App\Models\OrderItemRecord;
use App\Models\OrderRecord;
use App\Models\UserRecord;
use Illuminate\Validation\Rule;
use TabulatorManager\Laravel\TableDefinition;

final class TableDefinitions
{
    public static function users(): TableDefinition
    {
        return (new TableDefinition(
            fn () => UserRecord::query(),
            [
                'id' => ['column' => 'id', 'sortable' => true, 'operators' => ['=', '!=', 'in']],
                'name' => ['column' => 'name', 'sortable' => true, 'operators' => ['contains', 'starts_with', 'ends_with', '=']],
                'email' => ['column' => 'email', 'sortable' => true, 'operators' => ['contains', '=']],
                'role' => ['column' => 'role', 'sortable' => true, 'operators' => ['=', 'in', 'not_in']],
                'department_title' => ['column' => 'department_title', 'sortable' => true, 'operators' => ['contains', '=', 'in']],
                'status' => ['column' => 'status', 'sortable' => true, 'operators' => ['=', '!=', 'in', 'not_in']],
                'score' => ['column' => 'score', 'sortable' => true, 'operators' => ['=', '!=', '>', '>=', '<', '<=', 'between']],
                'progress' => ['column' => 'progress', 'sortable' => true, 'operators' => ['>=', '<=', 'between']],
                'is_verified' => ['column' => 'is_verified', 'type' => 'boolean', 'sortable' => true, 'operators' => ['=']],
                'notes' => ['column' => 'notes', 'operators' => ['contains', 'is_null', 'is_not_null']],
                'jalali_date' => ['column' => 'created_at', 'type' => 'jalali_datetime', 'sortable' => true, 'operators' => ['=', '>=', '<=', 'jalali_date_range', 'date_range']],
                'created_at' => ['column' => 'created_at', 'type' => 'jalali_datetime', 'sortable' => true, 'operators' => ['=', '>=', '<=', 'jalali_date_range', 'date_range']],
                'search' => [
                    'relations' => [
                        ['column' => 'name'],
                        ['column' => 'email'],
                        ['column' => 'notes'],
                    ],
                    'operators' => ['contains'],
                ],
            ],
            stableOrderColumn: 'id',
            defaultPageSize: 20,
            maxPageSize: 100,
            tableId: 'users'
        ))
            ->withChoices([
                'status' => [
                    ['id' => 'active', 'title' => 'فعال', 'className' => 'success'],
                    ['id' => 'inactive', 'title' => 'غیرفعال', 'className' => 'danger'],
                    ['id' => 'pending', 'title' => 'در انتظار', 'className' => 'warning'],
                ],
                'role' => [
                    ['id' => 'Admin', 'title' => 'Admin', 'className' => 'danger'],
                    ['id' => 'Engineer', 'title' => 'Engineer', 'className' => 'primary'],
                    ['id' => 'Designer', 'title' => 'Designer', 'className' => 'info'],
                    ['id' => 'Product Manager', 'title' => 'Product Manager', 'className' => 'warning'],
                    ['id' => 'Lead Architect', 'title' => 'Lead Architect', 'className' => 'dark'],
                    ['id' => 'QA Analyst', 'title' => 'QA Analyst', 'className' => 'secondary'],
                ],
                'is_verified' => [
                    ['id' => 'true', 'title' => 'تاییدشده', 'className' => 'success'],
                    ['id' => 'false', 'title' => 'تاییدنشده', 'className' => 'danger'],
                ],
            ])
            ->withEditable([
                'name' => ['column' => 'name', 'rules' => ['required', 'string', 'min:2', 'max:120']],
                'score' => ['column' => 'score', 'rules' => ['required', 'integer', 'min:0', 'max:100']],
                'role' => ['column' => 'role', 'rules' => ['required', Rule::in(['Admin', 'Engineer', 'Designer', 'Product Manager', 'Lead Architect', 'QA Analyst'])]],
                'status' => ['column' => 'status', 'rules' => ['required', Rule::in(['active', 'inactive', 'pending'])]],
            ])
            ->withActions([
                'toggle_status' => [
                    'handler' => function (UserRecord $user) {
                        $user->status = $user->status === 'active' ? 'inactive' : 'active';
                        $user->save();
                        return $user->fresh();
                    },
                ],
                'toggle_verified' => [
                    'handler' => function (UserRecord $user) {
                        $user->is_verified = !$user->is_verified;
                        $user->save();
                        return $user->fresh();
                    },
                ],
                'delete' => [
                    'authorize' => fn ($actor, UserRecord $user) => $user->id !== 5,
                    'handler' => function (UserRecord $user) {
                        $id = $user->id;
                        $user->delete();
                        return ['deleted' => true, 'id' => $id];
                    },
                ],
            ]);
    }

    public static function orders(): TableDefinition
    {
        return (new TableDefinition(
            fn () => OrderRecord::query(),
            [
                'id' => ['column' => 'id', 'sortable' => true, 'operators' => ['=', '!=', 'in']],
                'order_number' => ['column' => 'order_number', 'sortable' => true, 'operators' => ['contains', 'starts_with', '=']],
                'customer' => ['column' => 'customer', 'sortable' => true, 'operators' => ['contains', '=']],
                'customer_tier' => ['column' => 'customer_tier', 'sortable' => true, 'operators' => ['=', 'in', 'not_in']],
                'customer_role' => ['relation' => 'user', 'column' => 'role', 'operators' => ['=', 'in']],
                'amount' => ['column' => 'amount', 'sortable' => true, 'operators' => ['=', '!=', '>', '>=', '<', '<=', 'between']],
                'status' => ['column' => 'status', 'sortable' => true, 'operators' => ['=', '!=', 'in', 'not_in']],
                'is_urgent' => ['column' => 'is_urgent', 'type' => 'boolean', 'sortable' => true, 'operators' => ['=']],
                'order_date' => ['column' => 'ordered_at', 'type' => 'jalali_datetime', 'sortable' => true, 'operators' => ['=', '>=', '<=', 'jalali_date_range', 'date_range']],
                'ordered_at' => ['column' => 'ordered_at', 'type' => 'jalali_datetime', 'sortable' => true, 'operators' => ['=', '>=', '<=', 'jalali_date_range', 'date_range']],
                'search' => [
                    'relations' => [
                        ['column' => 'order_number'],
                        ['column' => 'customer'],
                        ['relation' => 'user', 'column' => 'email'],
                    ],
                    'operators' => ['contains'],
                ],
            ],
            stableOrderColumn: 'id',
            defaultPageSize: 20,
            maxPageSize: 100,
            tableId: 'orders'
        ))
            ->withRelations(['user:id,name,email,role'])
            ->withChoices([
                'status' => [
                    ['id' => 'completed', 'title' => 'تکمیل‌شده', 'className' => 'success'],
                    ['id' => 'processing', 'title' => 'در حال پردازش', 'className' => 'warning'],
                    ['id' => 'cancelled', 'title' => 'لغوشده', 'className' => 'danger'],
                ],
                'customer_tier' => [
                    ['id' => 'gold', 'title' => 'طلایی', 'className' => 'warning'],
                    ['id' => 'silver', 'title' => 'نقره‌ای', 'className' => 'info'],
                    ['id' => 'bronze', 'title' => 'برنزی', 'className' => 'secondary'],
                ],
            ])
            ->withEditable([
                'customer' => ['column' => 'customer', 'rules' => ['required', 'string', 'min:2', 'max:120'], 'authorize' => fn ($actor, OrderRecord $o) => !$o->locked],
                'amount' => ['column' => 'amount', 'rules' => ['required', 'integer', 'min:0', 'max:1000000'], 'authorize' => fn ($actor, OrderRecord $o) => !$o->locked],
                'status' => ['column' => 'status', 'rules' => ['required', Rule::in(['completed', 'processing', 'cancelled'])], 'authorize' => fn ($actor, OrderRecord $o) => !$o->locked],
            ])
            ->withActions([
                'toggle_urgent' => [
                    'authorize' => fn ($actor, OrderRecord $o) => !$o->locked,
                    'handler' => function (OrderRecord $order) {
                        $order->is_urgent = !$order->is_urgent;
                        $order->save();
                        return $order->fresh()->load('user:id,name,email,role');
                    },
                ],
                'advance_status' => [
                    'authorize' => fn ($actor, OrderRecord $o) => !$o->locked,
                    'handler' => function (OrderRecord $order) {
                        $next = match ($order->status) {
                            'processing' => 'completed',
                            'completed' => 'cancelled',
                            default => 'processing',
                        };
                        $order->status = $next;
                        $order->completion = $next === 'completed' ? 100 : ($next === 'processing' ? 55 : 0);
                        $order->save();
                        return $order->fresh()->load('user:id,name,email,role');
                    },
                ],
                'approve_popup' => [
                    'rules' => ['note' => ['nullable', 'string', 'max:200']],
                    'authorize' => fn ($actor, OrderRecord $o) => !$o->locked,
                    'handler' => function (OrderRecord $order) {
                        $order->status = 'completed';
                        $order->completion = 100;
                        $order->save();
                        return $order->fresh()->load('user:id,name,email,role');
                    },
                ],
                'delete' => [
                    'authorize' => fn ($actor, OrderRecord $o) => !$o->locked,
                    'handler' => function (OrderRecord $order) {
                        $id = $order->id;
                        OrderItemRecord::query()->where('order_id', $id)->delete();
                        $order->delete();
                        return ['deleted' => true, 'id' => $id];
                    },
                ],
            ]);
    }

    public static function orderItems(int $orderId): TableDefinition
    {
        return (new TableDefinition(
            fn () => OrderItemRecord::query()->where('order_id', $orderId),
            [
                'id' => ['column' => 'id', 'sortable' => true, 'operators' => ['=']],
                'sku' => ['column' => 'sku', 'sortable' => true, 'operators' => ['contains', '=']],
                'product_name' => ['column' => 'product_name', 'sortable' => true, 'operators' => ['contains', '=']],
                'qty' => ['column' => 'qty', 'sortable' => true, 'operators' => ['=', '>=', '<=', 'between']],
                'unit_price' => ['column' => 'unit_price', 'sortable' => true, 'operators' => ['=', '>=', '<=', 'between']],
                'line_total' => ['column' => 'line_total', 'sortable' => true, 'operators' => ['=', '>=', '<=', 'between']],
                'fulfilled' => ['column' => 'fulfilled', 'type' => 'boolean', 'sortable' => true, 'operators' => ['=']],
            ],
            stableOrderColumn: 'id',
            defaultPageSize: 10,
            maxPageSize: 50,
            tableId: "order_items_{$orderId}"
        ))
            ->withEditable([
                'qty' => ['column' => 'qty', 'rules' => ['required', 'integer', 'min:1', 'max:500']],
            ])
            ->withActions([
                'toggle_fulfilled' => [
                    'handler' => function (OrderItemRecord $item) {
                        $item->fulfilled = !$item->fulfilled;
                        $item->save();
                        return $item->fresh();
                    },
                ],
            ]);
    }
}
