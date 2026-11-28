<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class OrderRecord extends Model
{
    protected $table = 'orders';

    protected $guarded = [];

    protected $casts = [
        'user_id' => 'integer',
        'amount' => 'integer',
        'completion' => 'integer',
        'is_urgent' => 'boolean',
        'locked' => 'boolean',
        'items_count' => 'integer',
        'tags' => 'array',
    ];

    public function user(): BelongsTo
    {
        return $this->belongsTo(UserRecord::class, 'user_id');
    }

    public function items(): HasMany
    {
        return $this->hasMany(OrderItemRecord::class, 'order_id');
    }
}
