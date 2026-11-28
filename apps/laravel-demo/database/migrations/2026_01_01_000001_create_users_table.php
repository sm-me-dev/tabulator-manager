<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('users', function (Blueprint $table) {
            $table->id();
            $table->string('name');
            $table->string('email')->unique();
            $table->string('role');
            $table->string('department_title')->default('Engineering');
            $table->string('status');
            $table->integer('score');
            $table->integer('progress')->default(50);
            $table->boolean('is_verified')->default(true);
            $table->json('tags')->nullable();
            $table->string('profile_url')->nullable();
            $table->string('avatar')->nullable();
            $table->string('banner')->nullable();
            $table->text('notes')->nullable();
            $table->string('jalali_date');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('users');
    }
};
