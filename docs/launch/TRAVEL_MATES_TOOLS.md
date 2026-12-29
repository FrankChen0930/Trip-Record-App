# Travel mates tools — ChatGPT client contract

Synthetic examples only. No connector was published or connected in this run. These operations use the existing authenticated HTTP operations service and remote MCP endpoint. Never call add_lodging to update an existing shared hotel.

| Tool / OAuth scope (same name) | Result |
|---|---|
| get_shared_summary | This granted trip's allowlisted shared flight/lodging rows, versions, active participant nicknames and planner label. No private bookings, history, invitation capabilities or expenses. |
| propose_shared_update | Pending update of one EXISTING shared item. No booking creation and no direct execution. |

POST /api/ai/operations with Bearer access token and JSON {"operation":"get_shared_summary","input":{"tripId":"44000000-0000-4000-8000-000000000080"}}. MCP tools/call passes the same input object as arguments. MCP tools/list filters by current grant, writes enablement and the database capability RPC. Metadata trip_record_proposals_supported adds propose_shared_update only when server writes are enabled, resolver configuration is valid and the database reports the migration ready. Existing five read scopes and four enabled create/booking/expense proposals retain their meanings.

“只協作這趟旅程” chooses exactly one trip, grant_mode=trips, no exclusions, exactly list_trips get_itinerary get_shared_summary propose_shared_update. list_trips is filtered before pagination; get_itinerary is restricted to that trip. A client must request all four scopes to offer this preset. The App shows read/write details and 30-day expiry; advanced settings expand separately. Activating this new grant preserves existing client grants. Refresh accepts the original scope set (or an omitted scope); it cannot widen or change trips. Revocation, expiry, participant removal and account suspension are rechecked, including replay. The App uses the proposing member's own login to confirm.

JSON Schemas (additionalProperties=false at every input object boundary):

get_shared_summary:

```json
{
  "type": "object",
  "additionalProperties": false,
  "required": [
    "tripId"
  ],
  "properties": {
    "tripId": {
      "type": "string",
      "format": "uuid"
    }
  }
}
```

propose_shared_update:

```json
{
  "type": "object",
  "additionalProperties": false,
  "required": [
    "tripId",
    "itemId",
    "expectedVersion",
    "requestId",
    "patch"
  ],
  "properties": {
    "tripId": {
      "type": "string",
      "format": "uuid"
    },
    "itemId": {
      "type": "string",
      "format": "uuid"
    },
    "expectedVersion": {
      "type": "integer",
      "minimum": 1
    },
    "requestId": {
      "type": "string",
      "format": "uuid"
    },
    "patch": {
      "type": "object",
      "additionalProperties": false,
      "minProperties": 1,
      "properties": {
        "status": {
          "enum": [
            "pending",
            "booked",
            "cancelled"
          ]
        },
        "assignee": {
          "type": [
            "string",
            "null"
          ],
          "format": "uuid"
        },
        "summary": {
          "type": "object",
          "additionalProperties": false,
          "minProperties": 1,
          "properties": {
            "name": {
              "type": "string",
              "maxLength": 300
            },
            "flight_no": {
              "type": "string",
              "maxLength": 300
            },
            "dep_airport": {
              "type": "string",
              "maxLength": 300
            },
            "arr_airport": {
              "type": "string",
              "maxLength": 300
            },
            "dep_terminal": {
              "type": "string",
              "maxLength": 300
            },
            "arr_terminal": {
              "type": "string",
              "maxLength": 300
            },
            "dep_local": {
              "type": "string",
              "maxLength": 300
            },
            "arr_local": {
              "type": "string",
              "maxLength": 300
            },
            "dep_tz": {
              "type": "string",
              "maxLength": 300
            },
            "arr_tz": {
              "type": "string",
              "maxLength": 300
            },
            "address": {
              "type": "string",
              "maxLength": 300
            },
            "description": {
              "type": "string",
              "maxLength": 300
            },
            "map_url": {
              "type": "string",
              "maxLength": 300
            },
            "website_url": {
              "type": "string",
              "maxLength": 300
            },
            "check_in": {
              "type": "string",
              "maxLength": 300
            },
            "check_out": {
              "type": "string",
              "maxLength": 300
            }
          }
        }
      }
    }
  }
}
```

Summary keys are the union shown above: the server enforces the item's actual flight/lodging allowlist, dates, zones, public origins and sensitive-text policy. summary is a partial merge into that existing item; status and assignee are optional. expectedVersion is the ITEM version from get_shared_summary, not a trip/import version. assignee must name a currently active participant or be null. requestId is a client-generated UUID, stable for exact retries; changing trip, item, version, patch or grant with that actor/requestId returns MATES_REPLAY_MISMATCH. Use a new requestId after refreshing a conflict. Proposals expire after 24 hours. Do not infer booked status from a URL, address or private material.

First successful preparation (HTTP requestId tracing field omitted):

```json
{
  "ok": true,
  "data": {
    "status": "pending",
    "proposalId": "44000000-0000-4000-8000-000000000090",
    "confirmationUrl": "https://app.example.test/trip/44000000-0000-4000-8000-000000000080/shared-proposals/44000000-0000-4000-8000-000000000090"
  }
}
```

Direct the member to that App link. Preview shows before/after public fields, normalized website link, status, assignee nicknames, expected version and expiry. Only the proposer may read/confirm/cancel. The App session calls app_mates_proposal(read/confirm/cancel); there is no tool for confirmation. Confirmation uses the SAME participant lock, item CAS, history and undo rules as manual edits. History source/origin is ai. Cancel updates the proposal state only and makes no shared-item/history write. Exact preparation retries return the same proposalId; applied retries add receipt {id,version,history_id}; cancelled retries remain cancelled. Two competing confirmations cannot overwrite a newer version. Undo is available in the App to that actor only while the entity's version is unchanged.

HTTP failure: {"ok":false,"error":{"code":"MATES_CONFLICT","status":409},"requestId":"…"}. MCP returns the same envelope as a text content block with isError=true. Do not expose raw database/provider errors.

| Code | HTTP status | Client action |
|---|---|---|
| invalid_token | 401 | Member renews login/authorization. |
| FORBIDDEN / MATES_FORBIDDEN | 403 | Grant, account or participation no longer permits this action. |
| NOT_FOUND | 404 | Trip outside grant; do not enumerate other trips. |
| INVALID_INPUT / MATES_INVALID / INVALID_ID | 400 (MATES_INVALID / INVALID_INPUT), 403 (existing INVALID_ID mapping) | Repair malformed input; do not retry unchanged. |
| MATES_PRIVATE_OR_INVALID | 400 | Remove personal, booking, payment or credential-like text. Rejected text is never stored in proposals/history. |
| MATES_PUBLIC_URL_REQUIRED | 400 | Use a public HTTPS origin or supported Google Maps search/place path. |
| MATES_ASSIGNEE | 400 | Refresh active participants. |
| MATES_CONFLICT | 409 | Refresh the item/version and ask for a fresh App review. |
| MATES_REPLAY_MISMATCH | 409 | Reused requestId has different content; start a new proposal. |
| MATES_PROPOSAL_EXPIRED | 409 (App RPC symbolic error) | Cancelled/expired proposal cannot be confirmed; prepare anew. |
| WRITE_TOOLS_DISABLED | 403 | Backend/feature is unavailable; use the App form. |
| AUTHORIZATION_UNAVAILABLE / OPERATION_REFUSED | 503 | Fail closed; retry only after service recovery. |

WebMCP: on the logged-in trip page, get_shared_summary and list_assignments take {}. propose_shared_update uses the same schema minus tripId: the page supplies it, and a caller-supplied tripId is refused. It uses the page session, returns the same proposal link, and cannot confirm. navigator.modelContext provideContext/registerTool are feature-detected and guarded; unregister/clear and an AbortSignal remove tools on account switch, trip change, pagehide and unmount. No token or draft payload is stored in browser storage. The 2026-12-24 [draft](https://webmachinelearning.github.io/webmcp/) now describes window.toolManager with naturalLanguageProperties and abort-based cleanup; that shape is also feature-detected. Missing or incompatible APIs leave the paste/form entry working. Fake browser API tests are not proof of ChatGPT desktop access or platform permissions.

Residual limits: conservative website origins allow 2–4 DNS labels, reject labels >=24 characters, >=12 mixed letters/digits or mixed case, hex-like >=8, invalid/UUID/underscore labels, known management words and all query/fragment/path credentials. Maps are limited to supported public Google search/place paths. These are heuristics: short meaningful-looking secrets or a server that treats an innocent origin as a capability cannot be identified semantically. Public URLs require the member's preview; disguised sensitive prose can still evade pattern checks. No URL is fetched during validation.
