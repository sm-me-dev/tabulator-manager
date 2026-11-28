<?php

namespace TabulatorManager\Laravel;

use Illuminate\Http\JsonResponse;

/**
 * Presents a pipeline result as a JSON HTTP response.
 *
 * Response shape: { data: [...], meta: { current_page, per_page, total, last_page, from?, to? }, choices?, columns? }
 */
final class JsonPresenter
{
    public function present(array $result): JsonResponse
    {
        $payload = [
            "data" => $result["data"],
            "meta" => $result["meta"],
        ];

        if (isset($result["choices"])) {
            $payload["choices"] = $result["choices"];
        }
        if (isset($result["columns"])) {
            $payload["columns"] = $result["columns"];
        }

        return response()->json($payload);
    }
}
