<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class UserRecord extends Model
{
    protected $table = 'users';

    protected $guarded = [];

    protected $casts = [
        'score' => 'integer',
        'progress' => 'integer',
        'is_verified' => 'boolean',
        'tags' => 'array',
    ];

    public function orders(): HasMany
    {
        return $this->hasMany(OrderRecord::class, 'user_id');
    }
}
