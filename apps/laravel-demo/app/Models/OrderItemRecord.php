<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class OrderItemRecord extends Model
{
    protected $table = 'order_items';

    protected $guarded = [];

    protected $casts = [
        'order_id' => 'integer',
        'qty' => 'integer',
        'unit_price' => 'integer',
        'line_total' => 'integer',
        'fulfilled' => 'boolean',
    ];

    public function order(): BelongsTo
    {
        return $this->belongsTo(OrderRecord::class, 'order_id');
    }
}
