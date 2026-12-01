"""Generates n8n/workflows/*.json.

The workflow JSON is the deliverable; this script exists so the embedded
JavaScript stays readable in one place instead of as escaped strings.
Run: python n8n/scripts/build-workflows.py
"""
import json
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "workflows"
SMTP = {"smtp": {"id": "LLmailpitSmtp001", "name": "Mailpit SMTP"}}
ERROR_WF_ID = "LLerrorHandler01"
FROM = "LendLoop <no-reply@lendloop.local>"

# Shared by every node that signs a call to Convex. Same format as
# convex/lib/hmac.ts: `${ts}.${METHOD}.${path}.${body}`.
SIGN_FN = """const crypto = require('crypto');
function signFor(method, path, body) {
  const ts = Math.floor(Date.now() / 1000).toString();
  const sig = crypto.createHmac('sha256', $env.N8N_TO_CONVEX_SECRET)
    .update(`${ts}.${method}.${path}.${body}`).digest('hex');
  return { ts, sig };
}
"""

VERIFY_CODE = """// Verifies the HMAC Convex put on this request before anything else runs.
// Convex sends compact JSON.stringify output, and JSON.stringify(JSON.parse(x))
// reproduces it byte for byte, so the parsed body can be re-serialised.
const crypto = require('crypto');
const PATH = '/webhook/lendloop-loan-event';
const WINDOW_SECONDS = 300;

const { headers, body } = $input.first().json;
const ts = headers['x-lendloop-timestamp'] || '';
const sig = String(headers['x-lendloop-signature'] || '');
const now = Math.floor(Date.now() / 1000);

let valid = false;
if (/^\\d+$/.test(ts) && Math.abs(now - Number(ts)) <= WINDOW_SECONDS) {
  const expected = crypto.createHmac('sha256', $env.CONVEX_TO_N8N_SECRET)
    .update(`${ts}.POST.${PATH}.${JSON.stringify(body)}`).digest('hex');
  valid = sig.length === expected.length &&
    crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}
// Convex reuses eventId across its retries. An id we already delivered
// (a retry after a lost response, or a replay inside the window) is
// acknowledged without sending a second email.
const seen = $getWorkflowStaticData('global').deliveredEvents || {};
const duplicate = valid && Boolean(seen[body.eventId]);
// Only the verified event moves on; headers are dropped here.
return [{ json: { valid, duplicate, event: valid ? body : null } }];
"""

COMPOSE_CODE = """// One short message per event. Uses only the fields Convex sent.
const e = $json.event;
const dates = `${e.startDate} to ${e.endDate}`;
const lines = {
  requested: [`New request for your ${e.toolName}`, `${e.otherPartyName} would like to borrow your ${e.toolName} (${dates}). Open LendLoop to approve or decline.`],
  approved: [`Approved: ${e.toolName}`, `${e.otherPartyName} approved your request for the ${e.toolName} (${dates}).`],
  declined: [`Not this time: ${e.toolName}`, `Your request for the ${e.toolName} (${dates}) was declined.`],
  returned: [`Returned: ${e.toolName}`, `${e.otherPartyName} marked the ${e.toolName} as returned. Thanks for borrowing.`],
}[e.event];
if (!lines) throw new Error(`Unknown event type: ${e.event}`);
return [{ json: { to: e.recipient.email, name: e.recipient.name, subject: lines[0], text: `Hi ${e.recipient.name},\\n\\n${lines[1]}\\n\\nLendLoop` } }];
"""

REMEMBER_CODE = """// Marks the event as delivered only after the email went out, so a failed
// send is still retried by Convex. Entries older than a day are pruned
// (Convex gives up retrying after ~30 seconds).
const store = $getWorkflowStaticData('global');
const seen = store.deliveredEvents || {};
const now = Date.now();
for (const [id, at] of Object.entries(seen)) if (now - at > 86400000) delete seen[id];
seen[$('Verify signature').first().json.event.eventId] = now;
store.deliveredEvents = seen;
return [{ json: { ok: true } }];
"""

SIGN_GET_CODE = SIGN_FN + """const { ts, sig } = signFor('GET', '/n8n/overdue-loans', '');
return [{ json: { ts, sig } }];
"""

SPLIT_CODE = """// One item per overdue loan. An empty list ends the run quietly.
return ($json.loans || []).map((loan) => ({ json: loan }));
"""

SIGN_WRITEBACK_CODE = SIGN_FN + """// Runs once per reminder. The email node's error branch also lands here,
// so a failed send is written back as "failed" instead of vanishing.
const loan = $('Split into loans').item.json;
const failed = Boolean($json.error);
const body = JSON.stringify({
  loanId: loan.loanId,
  reminderDate: loan.reminderDate,
  status: failed ? 'failed' : 'sent',
  ...(failed ? { detail: String($json.error.message || $json.error).slice(0, 300) } : {}),
});
const { ts, sig } = signFor('POST', '/n8n/reminders', body);
return { json: { body, ts, sig } };
"""

ALERT_CODE = """// Turns an n8n error event into a short alert. Payload data of the failed
// run is not copied into the alert, only where and why it failed.
const ex = $json.execution || {};
const wf = $json.workflow || {};
const text = [
  `Workflow: ${wf.name} (${wf.id})`,
  `Execution: ${ex.id} (${ex.mode})`,
  `Failed node: ${ex.lastNodeExecuted}`,
  `Error: ${ex.error && ex.error.message}`,
  ex.url ? `Open: ${ex.url}` : '',
].filter(Boolean).join('\\n');
console.log(`[lendloop-alert] ${text.replace(/\\n/g, ' | ')}`);
return [{ json: { subject: `[LendLoop] n8n run failed: ${wf.name}`, text } }];
"""

RETRY = {"retryOnFail": True, "maxTries": 3, "waitBetweenTries": 3000}


def node(name, type_, version, pos, params, **extra):
    return {"parameters": params, "name": name, "type": type_, "typeVersion": version, "position": pos, **extra}


def code(name, pos, js, mode="runOnceForAllItems"):
    params = {"jsCode": js}
    if mode != "runOnceForAllItems":
        params["mode"] = mode
    return node(name, "n8n-nodes-base.code", 2, pos, params)


def email(name, pos, to, subject, text, **extra):
    return node(
        name,
        "n8n-nodes-base.emailSend",
        2.1,
        pos,
        {"fromEmail": FROM, "toEmail": to, "subject": subject, "emailFormat": "text", "text": text, "options": {}},
        credentials=SMTP,
        **extra,
    )


def link(*pairs):
    """pairs: (from, to) or (from, to, outputIndex)."""
    conns = {}
    for p in pairs:
        src, dst, idx = (p + (0,))[:3]
        outs = conns.setdefault(src, {"main": []})["main"]
        while len(outs) <= idx:
            outs.append([])
        outs[idx].append({"node": dst, "type": "main", "index": 0})
    return conns


def workflow(id_, name, nodes, connections, error_wf=True):
    settings = {"executionOrder": "v1", "saveDataErrorExecution": "all", "saveDataSuccessExecution": "all"}
    if error_wf:
        settings["errorWorkflow"] = ERROR_WF_ID
    return {"id": id_, "name": name, "active": False, "nodes": nodes, "connections": connections, "settings": settings, "pinData": {}}


loan_event = workflow(
    "LLloanEventNotif",
    "LendLoop: loan event notification",
    [
        node(
            "Loan event webhook",
            "n8n-nodes-base.webhook",
            2,
            [0, 0],
            {"httpMethod": "POST", "path": "lendloop-loan-event", "responseMode": "responseNode", "options": {}},
            webhookId="5d0c3a7e-6f4b-4d8e-9a51-3c2b1a0f0001",
        ),
        code("Verify signature", [220, 0], VERIFY_CODE),
        node(
            "Signature valid?",
            "n8n-nodes-base.if",
            1,
            [440, 0],
            {"conditions": {"boolean": [{"value1": "={{ $json.valid }}", "value2": True}]}},
        ),
        node(
            "New event?",
            "n8n-nodes-base.if",
            1,
            [660, -100],
            {"conditions": {"boolean": [{"value1": "={{ $json.duplicate }}", "value2": False}]}},
        ),
        code("Compose message", [880, -200], COMPOSE_CODE),
        email("Email the user", [1100, -200], "={{ $json.to }}", "={{ $json.subject }}", "={{ $json.text }}", **RETRY),
        code("Remember event", [1320, -200], REMEMBER_CODE),
        node(
            "Respond 200",
            "n8n-nodes-base.respondToWebhook",
            1,
            [1540, -100],
            {"respondWith": "json", "responseBody": '={{ { "ok": true } }}', "options": {}},
        ),
        node(
            "Respond 401",
            "n8n-nodes-base.respondToWebhook",
            1,
            [660, 120],
            {"respondWith": "text", "responseBody": "Unauthorized", "options": {"responseCode": 401}},
        ),
    ],
    link(
        ("Loan event webhook", "Verify signature"),
        ("Verify signature", "Signature valid?"),
        ("Signature valid?", "New event?", 0),
        ("Signature valid?", "Respond 401", 1),
        ("New event?", "Compose message", 0),
        ("New event?", "Respond 200", 1),
        ("Compose message", "Email the user"),
        ("Email the user", "Remember event"),
        ("Remember event", "Respond 200"),
    ),
)

overdue = workflow(
    "LLoverdueRemind1",
    "LendLoop: daily overdue reminders",
    [
        node(
            "Every day at 08:00",
            "n8n-nodes-base.scheduleTrigger",
            1.2,
            [0, 0],
            {"rule": {"interval": [{"field": "days", "triggerAtHour": 8}]}},
        ),
        # Lets an operator (or `n8n execute`) run a catch-up outside the schedule.
        node("Run now", "n8n-nodes-base.manualTrigger", 1, [0, 160], {}),
        code("Sign fetch", [220, 0], SIGN_GET_CODE),
        node(
            "Fetch overdue loans",
            "n8n-nodes-base.httpRequest",
            4.2,
            [440, 0],
            {
                "url": "={{ $env.CONVEX_SITE_URL }}/n8n/overdue-loans",
                "sendHeaders": True,
                "headerParameters": {
                    "parameters": [
                        {"name": "x-lendloop-timestamp", "value": "={{ $json.ts }}"},
                        {"name": "x-lendloop-signature", "value": "={{ $json.sig }}"},
                    ]
                },
                "options": {"timeout": 15000},
            },
            **RETRY,
        ),
        code("Split into loans", [660, 0], SPLIT_CODE),
        email(
            "Email the borrower",
            [880, 0],
            "={{ $json.borrowerEmail }}",
            "=Reminder: please return the {{ $json.toolName }}",
            "=Hi {{ $json.borrowerName }},\n\nThe {{ $json.toolName }} you borrowed was due back on {{ $json.endDate }} ({{ $json.daysOverdue }} day(s) ago). Please return it to the owner, or message them if you need a little longer.\n\nLendLoop",
            retryOnFail=True,
            maxTries=2,
            waitBetweenTries=5000,
            onError="continueErrorOutput",
        ),
        code("Sign write-back", [1100, 0], SIGN_WRITEBACK_CODE, mode="runOnceForEachItem"),
        node(
            "Write status to Convex",
            "n8n-nodes-base.httpRequest",
            4.2,
            [1320, 0],
            {
                "method": "POST",
                "url": "={{ $env.CONVEX_SITE_URL }}/n8n/reminders",
                "sendHeaders": True,
                "headerParameters": {
                    "parameters": [
                        {"name": "x-lendloop-timestamp", "value": "={{ $json.ts }}"},
                        {"name": "x-lendloop-signature", "value": "={{ $json.sig }}"},
                    ]
                },
                "sendBody": True,
                "contentType": "raw",
                "rawContentType": "application/json",
                "body": "={{ $json.body }}",
                "options": {"timeout": 15000},
            },
            **RETRY,
        ),
    ],
    link(
        ("Every day at 08:00", "Sign fetch"),
        ("Run now", "Sign fetch"),
        ("Sign fetch", "Fetch overdue loans"),
        ("Fetch overdue loans", "Split into loans"),
        ("Split into loans", "Email the borrower"),
        ("Email the borrower", "Sign write-back", 0),
        ("Email the borrower", "Sign write-back", 1),
        ("Sign write-back", "Write status to Convex"),
    ),
)

error_handler = workflow(
    ERROR_WF_ID,
    "LendLoop: error handler",
    [
        node("On workflow error", "n8n-nodes-base.errorTrigger", 1, [0, 0], {}),
        code("Format alert", [220, 0], ALERT_CODE),
        email("Email ops", [440, 0], "={{ $env.OPS_ALERT_EMAIL }}", "={{ $json.subject }}", "={{ $json.text }}", **RETRY),
    ],
    link(("On workflow error", "Format alert"), ("Format alert", "Email ops")),
    error_wf=False,
)

OUT.mkdir(exist_ok=True)
for fname, wf in [
    ("loan-event-notification.json", loan_event),
    ("overdue-reminders.json", overdue),
    ("error-handler.json", error_handler),
]:
    (OUT / fname).write_text(json.dumps(wf, indent=2) + "\n")
    print("wrote", OUT / fname)
