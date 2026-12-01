// =====================================================================
//  tracks.js · the delivery process itself
//  Checklist tracks per service package, plus the email templates.
//  Edit this file to change the process; nothing else needs touching.
// =====================================================================

/* Offsets are in days from an anchor.
   anchors: assignmentStart | projectStart | projectEnd | kickoff
   gate:    "access"  → step stays locked until tenant access is granted     */
const wk = (week, day = 0) => (week - 1) * 7 + day;

const PRE_KICKOFF = [
  { id: "pk-mail",   title: "Send pre-kickoff email",       anchor: "assignmentStart", off: 0,     est: 1,   tpl: "kickoff" },
  { id: "pk-sched",  title: "Schedule kickoff meeting",     anchor: "assignmentStart", off: 1,     est: 0.5, ics: true },
  { id: "pk-access", title: "Request tenant access",        anchor: "assignmentStart", off: 2,     est: 0.5, tpl: "accessRequest" },
  { id: "pk-cal",    title: "Book kickoff in your calendar", anchor: "kickoff",        off: -1,    est: 0.25, ics: true, ms: "calendar" }
];

const AFTER_ACCESS = [
  { id: "aa-setup",  title: "Set up tenant",                            anchor: "projectStart", off: wk(1),   est: 4, gate: "access" },
  { id: "aa-slides", title: "Copy service-package slides to project folder", anchor: "projectStart", off: wk(1), est: 0.5, gate: "access", ms: "drive" },
  { id: "aa-prep",   title: "Slide preparation",                        anchor: "projectStart", off: wk(1, 2), est: 4, gate: "access" }
];

const CLOSE = [
  { id: "cl-hand",  title: "Handover pack to client",  anchor: "projectEnd", off: -7, est: 3 },
  { id: "cl-close", title: "Close out and log final hours", anchor: "projectEnd", off: 0, est: 1 }
];

export const TRACKS = {
  "BFS-5W": {
    label: "BFS 1–5 · 5-week implementation",
    weeks: 5,
    phases: [
      { name: "Pre-kickoff",  items: PRE_KICKOFF },
      { name: "After access", items: AFTER_ACCESS },
      { name: "Implementation", items: [
        { id: "w2-conf", title: "Week 2 · configuration",        anchor: "projectStart", off: wk(2), est: 8 },
        { id: "w3-load", title: "Week 3 · data load & validation", anchor: "projectStart", off: wk(3), est: 8 },
        { id: "w4-uat",  title: "Week 4 · UAT support",          anchor: "projectStart", off: wk(4), est: 8 },
        { id: "w5-go",   title: "Week 5 · go live",              anchor: "projectStart", off: wk(5), est: 6 }
      ]},
      { name: "Close", items: CLOSE }
    ]
  },
  "BFS-13W": {
    label: "BFS 6–10 · 13-week implementation",
    weeks: 13,
    phases: [
      { name: "Pre-kickoff",  items: PRE_KICKOFF },
      { name: "After access", items: AFTER_ACCESS },
      { name: "Discovery", items: [
        { id: "d-work",  title: "Requirements workshops", anchor: "projectStart", off: wk(2), est: 12 },
        { id: "d-sign",  title: "Design sign-off",        anchor: "projectStart", off: wk(4), est: 4 }
      ]},
      { name: "Build", items: [
        { id: "b-conf1", title: "Configuration · round 1", anchor: "projectStart", off: wk(5), est: 16 },
        { id: "b-conf2", title: "Configuration · round 2", anchor: "projectStart", off: wk(7), est: 16 },
        { id: "b-load",  title: "Data load & validation",  anchor: "projectStart", off: wk(9), est: 10 }
      ]},
      { name: "Test & go live", items: [
        { id: "t-uat",   title: "UAT support",     anchor: "projectStart", off: wk(11), est: 12 },
        { id: "t-train", title: "Training",        anchor: "projectStart", off: wk(12), est: 8 },
        { id: "t-go",    title: "Go live",         anchor: "projectStart", off: wk(13), est: 6 }
      ]},
      { name: "Close", items: CLOSE }
    ]
  },
  "BES": {
    label: "BES",
    weeks: null,
    phases: [
      { name: "Pre-kickoff",  items: PRE_KICKOFF },
      { name: "After access", items: AFTER_ACCESS },
      { name: "Close", items: CLOSE }
    ]
  }
};

export const PACKAGES = [
  { id: "BFS-5W",  type: "BFS", label: "BFS 1–5 · 5-week" },
  { id: "BFS-13W", type: "BFS", label: "BFS 6–10 · 13-week" },
  { id: "BES",     type: "BES", label: "BES" }
];

export const EMAIL = {
  kickoff: {
    subject: "{{client}} | {{package}} | Pre-kickoff",
    body:
`Hi {{owner}},

Ahead of our kickoff for {{client}}, a short note on what to expect.

Scope: {{package}}
Assignment window: {{aStart}} to {{aEnd}}
Proposed kickoff: {{kickoffLocal}} ({{tz}}) — {{kickoffIst}} IST

Before we meet it would help to have:
  • confirmation of the tenant name we will be working in
  • the names of the people joining from your side
  • any validation requirements we should plan around

I will follow up separately with a tenant access request.

Best regards,
{{me}}
Initiatives-Z`
  },
  accessRequest: {
    subject: "Tenant access request | {{client}} | {{tenant}}",
    body:
`Hi {{owner}},

Please could you arrange access for me to the tenant below.

Client: {{client}}
Tenant name: {{tenant}}
Validation status: {{validation}}
Assignment: {{sfLink}}
Project end date: {{pEnd}}

Access is needed to begin configuration in week 1. I will attach a screenshot
of the access confirmation to the assignment record once granted.

Best regards,
{{me}}
Initiatives-Z`
  }
};

export function fillTemplate(which, vals) {
  const t = EMAIL[which];
  if (!t) return { subject: "", body: "" };
  const sub = (s) => String(s).replace(/\{\{(\w+)\}\}/g, (_, k) => (vals[k] ?? ""));
  return { subject: sub(t.subject), body: sub(t.body) };
}
