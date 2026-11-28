<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use TabulatorManager\Laravel\JalaliDate;

class DatabaseSeeder extends Seeder
{
    public static function seedFresh(): void
    {
        $roles = ['Admin', 'Engineer', 'Designer', 'Product Manager', 'Lead Architect', 'QA Analyst'];
        $departments = ['Core Platform', 'Commerce Engine', 'Design Systems', 'Infrastructure', 'Security', 'Analytics'];
        $statuses = ['active', 'active', 'active', 'inactive', 'pending'];
        $firstNames = ['Sarah', 'Alex', 'Elena', 'Marcus', 'Kaveh', 'Roya', 'David', 'Zara', 'Nima', 'Chloe', 'Liam', 'Fatemeh'];
        $lastNames = ['Chen', 'Vance', 'Rostami', 'Sterling', 'Tehrani', 'Miller', 'Rad', 'Kim', 'Moradi', 'Taylor', 'Nazari', 'Novak'];

        $boundaryDates = [
            0 => ['1403/01/01', '09:30:00'],
            1 => ['1403/08/15', '14:45:00'],
            2 => ['1403/12/30', '23:15:00'],
            3 => ['1404/01/01', '08:00:00'],
            4 => ['1402/12/29', '18:00:00'],
        ];

        $svgAvatar = 'data:image/svg+xml;utf8,' . rawurlencode('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" rx="8" fill="#0f766e"/><text x="20" y="25" font-size="14" text-anchor="middle" fill="#ffffff" font-family="sans-serif">TM</text></svg>');
        $svgBanner = 'data:image/svg+xml;utf8,' . rawurlencode('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"><rect width="120" height="40" rx="6" fill="#1e293b"/><text x="60" y="25" font-size="12" text-anchor="middle" fill="#38bdf8" font-family="sans-serif">Banner</text></svg>');

        $users = [];
        for ($i = 0; $i < 65; $i++) {
            $id = $i + 1;
            $fn = $firstNames[$i % count($firstNames)];
            $ln = $lastNames[($i * 3) % count($lastNames)];
            $role = $roles[$i % count($roles)];
            $dept = $departments[$i % count($departments)];
            $status = $statuses[$i % count($statuses)];
            $score = $i === 0 ? 0 : 40 + (($i * 17) % 60);
            $progress = $i === 0 ? 15 : (($i * 23) % 101);
            $isVerified = ($i % 4) !== 0;

            if (isset($boundaryDates[$i])) {
                [$jalaliDate, $timePart] = $boundaryDates[$i];
            } else {
                $day = 1 + ($i % 28);
                $month = 1 + ($i % 9);
                $jalaliDate = sprintf('1403/%02d/%02d', $month, $day);
                $timePart = '12:00:00';
            }

            $gregorian = JalaliDate::toGregorian($jalaliDate) ?? '2024-03-20';
            $timestamp = "{$gregorian} {$timePart}";

            $notes = match (true) {
                $i === 0 => 'Review 100% SLA & Team_Alpha',
                $i === 1 => "<script>alert('xss')</script>Verified Lead",
                $i % 7 === 0 => null,
                default => "Squad {$dept} #{$id}",
            };

            $users[] = [
                'id' => $id,
                'name' => "{$fn} {$ln}",
                'email' => strtolower("{$fn}.{$ln}{$id}@company.internal"),
                'role' => $role,
                'department_title' => $dept,
                'status' => $status,
                'score' => $score,
                'progress' => $progress,
                'is_verified' => $isVerified,
                'tags' => json_encode([
                    ['id' => 1 + ($i % 3), 'title' => $dept, 'className' => $status === 'active' ? 'success' : 'info'],
                    ['id' => 10 + ($i % 4), 'title' => $role, 'className' => 'primary'],
                ], JSON_UNESCAPED_UNICODE),
                'profile_url' => "https://example.test/users/{$id}",
                'avatar' => $svgAvatar,
                'banner' => $svgBanner,
                'notes' => $notes,
                'jalali_date' => $jalaliDate,
                'created_at' => $timestamp,
                'updated_at' => $timestamp,
            ];
        }

        $tiers = ['gold', 'silver', 'bronze'];
        $orderStatuses = ['completed', 'completed', 'processing', 'cancelled'];
        $productNames = ['Enterprise License', 'API Gateway Node', 'Audit Log Archive', 'Dedicated Runner', 'SSO Connector'];

        $orders = [];
        $orderItems = [];
        $itemId = 1;

        for ($i = 0; $i < 50; $i++) {
            $id = 1001 + $i;
            $user = $users[$i % count($users)];
            $amount = $i === 0 ? 0 : 150 + (($i * 83) % 4500);
            $status = $orderStatuses[$i % count($orderStatuses)];
            $completion = [100, 100, 62, 20][$i % 4];
            $tier = $tiers[$i % count($tiers)];

            if (isset($boundaryDates[$i])) {
                [$orderDate, $timePart] = $boundaryDates[$i];
            } else {
                $day = 1 + (($i * 3) % 28);
                $month = 1 + ($i % 8);
                $orderDate = sprintf('1403/%02d/%02d', $month, $day);
                $timePart = '12:00:00';
            }

            $gregorian = JalaliDate::toGregorian($orderDate) ?? '2024-03-20';
            $orderedAt = "{$gregorian} {$timePart}";
            $itemCount = 2 + ($i % 3);

            for ($k = 0; $k < $itemCount; $k++) {
                $qty = 1 + (($i + $k) % 4);
                $unitPrice = 100 + ((($i + 1) * ($k + 1) * 45) % 900);
                $orderItems[] = [
                    'id' => $itemId++,
                    'order_id' => $id,
                    'sku' => sprintf('SKU-%04d-%d', $id, $k + 1),
                    'product_name' => $productNames[($i + $k) % count($productNames)],
                    'qty' => $qty,
                    'unit_price' => $unitPrice,
                    'line_total' => $qty * $unitPrice,
                    'fulfilled' => ($k % 2) === 0,
                    'created_at' => $orderedAt,
                    'updated_at' => $orderedAt,
                ];
            }

            $orders[] = [
                'id' => $id,
                'order_number' => 'ORD-2026-' . (1000 + $i),
                'user_id' => $user['id'],
                'customer' => $user['name'],
                'customer_tier' => $tier,
                'amount' => $amount,
                'completion' => $completion,
                'status' => $status,
                'is_urgent' => ($i % 3) === 0,
                'locked' => $id === 1005,
                'tracking_url' => ($i % 6 === 5) ? null : 'https://example.test/orders/' . $id,
                'doc_slug' => 'invoice-' . $id,
                'items_count' => $itemCount,
                'tags' => json_encode([
                    ['id' => $id, 'title' => strtoupper($tier), 'className' => $tier === 'gold' ? 'warning' : 'info'],
                ], JSON_UNESCAPED_UNICODE),
                'order_date' => $orderDate,
                'ordered_at' => $orderedAt,
                'created_at' => $orderedAt,
                'updated_at' => $orderedAt,
            ];
        }

        DB::transaction(function () use ($users, $orders, $orderItems) {
            DB::table('order_items')->delete();
            DB::table('orders')->delete();
            DB::table('users')->delete();

            foreach (array_chunk($users, 25) as $chunk) {
                DB::table('users')->insert($chunk);
            }
            foreach (array_chunk($orders, 25) as $chunk) {
                DB::table('orders')->insert($chunk);
            }
            foreach (array_chunk($orderItems, 50) as $chunk) {
                DB::table('order_items')->insert($chunk);
            }
        });
    }

    public function run(): void
    {
        self::seedFresh();
    }
}
