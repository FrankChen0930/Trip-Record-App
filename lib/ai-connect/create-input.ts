/** Stage 1 input contract from the Sites appendix. No identity fields are accepted. */
export const proposalSchemas = {
 "create_trip": {
  "type": "object",
  "properties": {
   "requestId": {
    "type": "string",
    "minLength": 1,
    "maxLength": 128,
    "description": "同一提案重試必須使用相同的請求編號。"
   },
   "name": {
    "type": "string",
    "minLength": 1,
    "maxLength": 100
   },
   "startDate": {
    "type": "string",
    "format": "date"
   },
   "endDate": {
    "type": "string",
    "format": "date"
   },
   "timezone": {
    "type": "string",
    "minLength": 1,
    "maxLength": 64
   },
   "currency": {
    "type": "string",
    "pattern": "^[A-Z]{3}$"
   },
   "travelers": {
    "type": "integer",
    "minimum": 1,
    "maximum": 999
   },
   "flights": {
    "type": "array",
    "items": {
     "type": "object",
     "properties": {
      "flightNumber": {
       "type": "string",
       "minLength": 1,
       "maxLength": 16
      },
      "departure": {
       "type": "object",
       "properties": {
        "airport": {
         "type": "string",
         "pattern": "^[A-Z]{3}$"
        },
        "date": {
         "type": "string",
         "format": "date"
        },
        "time": {
         "type": "string",
         "pattern": "^([01][0-9]|2[0-3]):[0-5][0-9]$"
        },
        "timezone": {
         "type": "string",
         "minLength": 1,
         "maxLength": 64
        },
        "terminal": {
         "type": "string",
         "minLength": 1,
         "maxLength": 24
        }
       },
       "required": [
        "airport",
        "date",
        "time",
        "timezone"
       ],
       "additionalProperties": false
      },
      "arrival": {
       "type": "object",
       "properties": {
        "airport": {
         "type": "string",
         "pattern": "^[A-Z]{3}$"
        },
        "date": {
         "type": "string",
         "format": "date"
        },
        "time": {
         "type": "string",
         "pattern": "^([01][0-9]|2[0-3]):[0-5][0-9]$"
        },
        "timezone": {
         "type": "string",
         "minLength": 1,
         "maxLength": 64
        },
        "terminal": {
         "type": "string",
         "minLength": 1,
         "maxLength": 24
        }
       },
       "required": [
        "airport",
        "date",
        "time",
        "timezone"
       ],
       "additionalProperties": false
      },
      "status": {
       "type": "string",
       "enum": [
        "tentative",
        "confirmed"
       ]
      }
     },
     "required": [
      "flightNumber",
      "departure",
      "arrival",
      "status"
     ],
     "additionalProperties": false
    },
    "minItems": 1,
    "maxItems": 12
   },
   "lodgings": {
    "type": "array",
    "items": {
     "type": "object",
     "properties": {
      "name": {
       "type": "string",
       "minLength": 1,
       "maxLength": 150
      },
      "address": {
       "type": "string",
       "minLength": 1,
       "maxLength": 300
      },
      "checkIn": {
       "type": "string",
       "format": "date"
      },
      "checkOut": {
       "type": "string",
       "format": "date"
      },
      "timezone": {
       "type": "string",
       "minLength": 1,
       "maxLength": 64
      },
      "status": {
       "type": "string",
       "enum": [
        "tentative",
        "confirmed"
       ]
      },
      "url": {
       "type": "string",
       "minLength": 1,
       "maxLength": 1024
      }
     },
     "required": [
      "name",
      "checkIn",
      "checkOut",
      "timezone",
      "status"
     ],
     "additionalProperties": false
    },
    "minItems": 1,
    "maxItems": 12
   },
   "note": {
    "type": "string",
    "minLength": 1,
    "maxLength": 500
   }
  },
  "required": [
   "requestId",
   "name",
   "startDate",
   "endDate",
   "timezone"
  ],
  "additionalProperties": false
 },
 "add_flight": {
  "type": "object",
  "properties": {
   "scope": {
    "type": "object",
    "properties": {
     "tripId": {
      "type": "string",
      "format": "uuid"
     },
     "requestId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128,
      "description": "同一提案重試必須使用相同的請求編號。"
     }
    },
    "required": [
     "tripId",
     "requestId"
    ],
    "additionalProperties": false
   },
   "flight": {
    "type": "object",
    "properties": {
     "flightNumber": {
      "type": "string",
      "minLength": 1,
      "maxLength": 16
     },
     "departure": {
      "type": "object",
      "properties": {
       "airport": {
        "type": "string",
        "pattern": "^[A-Z]{3}$"
       },
       "date": {
        "type": "string",
        "format": "date"
       },
       "time": {
        "type": "string",
        "pattern": "^([01][0-9]|2[0-3]):[0-5][0-9]$"
       },
       "timezone": {
        "type": "string",
        "minLength": 1,
        "maxLength": 64
       },
       "terminal": {
        "type": "string",
        "minLength": 1,
        "maxLength": 24
       }
      },
      "required": [
       "airport",
       "date",
       "time",
       "timezone"
      ],
      "additionalProperties": false
     },
     "arrival": {
      "type": "object",
      "properties": {
       "airport": {
        "type": "string",
        "pattern": "^[A-Z]{3}$"
       },
       "date": {
        "type": "string",
        "format": "date"
       },
       "time": {
        "type": "string",
        "pattern": "^([01][0-9]|2[0-3]):[0-5][0-9]$"
       },
       "timezone": {
        "type": "string",
        "minLength": 1,
        "maxLength": 64
       },
       "terminal": {
        "type": "string",
        "minLength": 1,
        "maxLength": 24
       }
      },
      "required": [
       "airport",
       "date",
       "time",
       "timezone"
      ],
      "additionalProperties": false
     },
     "status": {
      "type": "string",
      "enum": [
       "tentative",
       "confirmed"
      ]
     }
    },
    "required": [
     "flightNumber",
     "departure",
     "arrival",
     "status"
    ],
    "additionalProperties": false
   }
  },
  "required": [
   "scope",
   "flight"
  ],
  "additionalProperties": false
 },
 "add_lodging": {
  "type": "object",
  "properties": {
   "scope": {
    "type": "object",
    "properties": {
     "tripId": {
      "type": "string",
      "format": "uuid"
     },
     "requestId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128,
      "description": "同一提案重試必須使用相同的請求編號。"
     }
    },
    "required": [
     "tripId",
     "requestId"
    ],
    "additionalProperties": false
   },
   "lodging": {
    "type": "object",
    "properties": {
     "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 150
     },
     "address": {
      "type": "string",
      "minLength": 1,
      "maxLength": 300
     },
     "checkIn": {
      "type": "string",
      "format": "date"
     },
     "checkOut": {
      "type": "string",
      "format": "date"
     },
     "timezone": {
      "type": "string",
      "minLength": 1,
      "maxLength": 64
     },
     "status": {
      "type": "string",
      "enum": [
       "tentative",
       "confirmed"
      ]
     },
     "url": {
      "type": "string",
      "minLength": 1,
      "maxLength": 1024
     }
    },
    "required": [
     "name",
     "checkIn",
     "checkOut",
     "timezone",
     "status"
    ],
    "additionalProperties": false
   }
  },
  "required": [
   "scope",
   "lodging"
  ],
  "additionalProperties": false
 }
} as const;
export type ProposalOperation = keyof typeof proposalSchemas;
export interface Endpoint { airport: string; date: string; time: string; timezone: string; terminal?: string }
export interface FlightInput { flightNumber: string; departure: Endpoint; arrival: Endpoint; status: 'tentative'|'confirmed' }
export interface LodgingInput { name: string; address?: string; checkIn: string; checkOut: string; timezone: string; status: 'tentative'|'confirmed'; url?: string }
export interface CreateInput { requestId: string; name: string; startDate: string; endDate: string; timezone: string; currency?: string; travelers?: number; flights?: FlightInput[]; lodgings?: LodgingInput[]; note?: string }
interface Schema { type: string; properties?: Record<string,Schema>; required?: readonly string[]; additionalProperties?: boolean; items?: Schema; minItems?: number; maxItems?: number; minLength?: number; maxLength?: number; format?: string; pattern?: string; enum?: readonly string[]; minimum?: number; maximum?: number }
const invalid = (): never => { throw new Error('INVALID_INPUT'); };
export function validDate(s: string) {
 const ms=Date.parse(s+'T00:00:00Z');
 return /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(ms) && new Date(ms).toISOString().slice(0,10)===s;
}
function validate(s: Schema,v: unknown): void {
 if(s.type==='object') {
  if(!v || typeof v!=='object' || Array.isArray(v)) invalid();
  const o=v as Record<string,unknown>;
  if(s.required?.some(k=>!(k in o)) || Object.keys(o).some(k=>!Object.hasOwn(s.properties??{},k))) invalid();
  for(const [k,value] of Object.entries(o)) validate(s.properties![k],value);
 } else if(s.type==='array') {
  if(!Array.isArray(v) || v.length<(s.minItems??0) || v.length>(s.maxItems??Infinity)) invalid();
  for(const item of v as unknown[]) validate(s.items!,item);
 } else if(s.type==='string') {
  if(typeof v!=='string') invalid();
  const t=v as string;
  if(!t.trim() || t.length<(s.minLength??0) || t.length>(s.maxLength??Infinity) || (s.pattern && !new RegExp(s.pattern).test(t)) || (s.enum && !s.enum.includes(t))) invalid();
  if(s.format==='date' && !validDate(t)) invalid();
  if(s.format==='uuid' && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(t)) invalid();
 } else if(s.type==='integer' && (!Number.isInteger(v) || Number(v)<s.minimum! || Number(v)>s.maximum!)) invalid();
}
export function timezone(zone: string) {
 try { if(zone.length>64 || (!zone.includes('/') && zone!=='UTC')) invalid(); new Intl.DateTimeFormat('en',{timeZone:zone}).format(0); } catch { invalid(); }
}
/** Resolve local wall time and reject DST gaps. No host timezone is involved. */
export function instant(e: Endpoint) {
 timezone(e.timezone);
 const wall=Date.parse(e.date+'T'+e.time+':00Z');
 const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:e.timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const local=(ms:number)=>{const p=Object.fromEntries(fmt.formatToParts(ms).map(p=>[p.type,p.value]));return Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`);};
 let ms=wall; for(let n=0;n<4;n++) ms+=wall-local(ms);
 if(local(ms)!==wall) invalid(); return ms;
}
export function parseProposal(operation: ProposalOperation,input: unknown): CreateInput | {scope:{tripId:string;requestId:string};flight?:FlightInput;lodging?:LodgingInput} {
 validate(proposalSchemas[operation],input);
 const i=input as CreateInput & {flight?:FlightInput;lodging?:LodgingInput};
 if(operation==='create_trip') {
  timezone(i.timezone);
  const days=(Date.parse(i.endDate)-Date.parse(i.startDate))/86400000;
  if(days<0 || days>3660) invalid();
 }
 for(const f of [...(i.flights??[]),...(i.flight?[i.flight]:[])]) {
  if(instant(f.arrival)<=instant(f.departure) || instant(f.arrival)-instant(f.departure)>7*86400000) invalid();
 }
 for(const l of [...(i.lodgings??[]),...(i.lodging?[i.lodging]:[])]) {
  timezone(l.timezone);
  const nights=(Date.parse(l.checkOut)-Date.parse(l.checkIn))/86400000;
  if(nights<=0 || nights>366) invalid();
  if(l.url) {try {const u=new URL(l.url);if(!['https:','http:'].includes(u.protocol) || u.username || u.password) invalid();} catch {invalid();}}
 }
 return input as ReturnType<typeof parseProposal>;
}
export function requiredScopes(operation: ProposalOperation,input: Record<string,unknown>): string[] {
 return [operation,...(operation==='create_trip' && input.flights?['add_flight']:[]),...(operation==='create_trip' && input.lodgings?['add_lodging']:[])];
}
