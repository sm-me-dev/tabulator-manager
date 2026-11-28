<?php

namespace TabulatorManager\Laravel;

use Illuminate\Http\JsonResponse;
use InvalidArgumentException;

/**
 * Thrown when a client supplies a structurally malformed or out-of-range
 * filter payload (for example an inverted or invalid Jalali date range).
 */
class InvalidFilterException extends InvalidArgumentException
{
    /**
     * @param array<string, list<string>> $errors
     */
    public function __construct(
        string $message,
        public readonly string $field = '',
        public readonly array $errors = []
    ) {
        parent::__construct($message, 422);
    }

    public function render(): JsonResponse
    {
        $payloadErrors = $this->errors;
        if ($payloadErrors === [] && $this->field !== '') {
            $payloadErrors = [$this->field => [$this->getMessage()]];
        }

        return response()->json([
            'message' => $this->getMessage(),
            'errors' => $payloadErrors,
        ], 422);
    }
}
