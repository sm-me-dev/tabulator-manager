<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('orders', function (Blueprint $table) {
            $table->id();
            $table->string('order_number')->unique();
            $table->unsignedBigInteger('user_id')->index();
            $table->string('customer');
            $table->string('customer_tier')->default('silver');
            $table->integer('amount');
            $table->integer('completion')->default(50);
            $table->string('status');
            $table->boolean('is_urgent')->default(false);
            $table->boolean('locked')->default(false);
            $table->string('tracking_url')->nullable();
            $table->string('doc_slug')->nullable();
            $table->integer('items_count')->default(0);
            $table->json('tags')->nullable();
            $table->string('order_date');
            $table->string('ordered_at');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('orders');
    }
};
