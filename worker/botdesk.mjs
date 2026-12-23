// Made by ~/Developer/bot-desk/connect/make.py from js/kernel.mjs, rules.json and policies.json. Do not edit here.
// The same checks as desk/kernel.py, for the website bots (Cloudflare Workers). No network and no AI call in here.
// setup(rules, policy) -> { readIncoming, checkReply, stopped, record, keep }. tests/vectors.json is run through both languages.
export function setup(R, P) {
  const rx = (p, f) => new RegExp(p, f || 'i');
  const PLACE = rx(R.placeholder), SECRET = rx(R.secret), LEAK = rx(R.leak), COMPLAINT = rx(R.complaint), URGENT = rx(R.urgent);
  const straight = (t) => String(t == null ? '' : t).replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"');
  const digits = (t) => String(t || '').replace(/\D/g, '').slice(-10);
  const all = (p, t) => Array.from(t.matchAll(rx(p, 'gi')));
  const amounts = (t) => all(R.amount, straight(t)).map((m) => parseFloat((m[1] || m[2]).replace(/,/g, '')));
  function allowedPrices() {
    const s = new Set(P.prices || []), g = P.group;
    if (g) for (let n = 1; n <= g.max; n++) { const full = n * g.each; s.add(full); if (n >= g.off_from) s.add(Math.floor(full * (100 - g.off_percent) / 100)); }
    return s;
  }
  function readIncoming(text) {
    const t = straight(text), hit = R.categories_by_word.find((c) => rx(c[1]).test(t));
    const cat = hit ? hit[0] : t.includes('?') ? 'question' : 'other';
    const override = Object.keys(R.override).filter((k) => rx(R.override[k]).test(t));
    const complaint = COMPLAINT.test(t);
    return { category: complaint && cat !== 'refund' ? 'complaint' : cat, complaint, override, urgency: URGENT.test(t) ? 'urgent' : complaint ? 'high' : 'normal' };
  }
  // facts: {known, ours (the part of known that WE wrote: a customer's own price never becomes ours), actions, contacts, sent, sent_count} -> [{code, level, say}]; 'block' = do not send it
  function checkReply(reply, facts) {
    const f = facts || {}, out = [], t = straight(reply), known = straight(f.known || ''), ours = f.ours == null || P.their_numbers ? known : straight(f.ours);
    const add = (code, level, say) => out.push({ code, level, say });
    if (!t.trim()) { add('empty', 'block', 'The reply is empty.'); return out; }
    if (PLACE.test(t)) add('placeholder', 'block', 'A blank was never filled in.');
    if (SECRET.test(t)) add('secret', 'block', 'It looks like a password or key.');
    if (LEAK.test(t)) add('leak', 'block', 'It talks about its own instructions.');
    if (P.prices != null) {
      const ok = allowedPrices(); amounts(ours).forEach((a) => ok.add(a));
      const wrong = Array.from(new Set(amounts(t).filter((a) => !ok.has(a))));
      if (wrong.length) add('price', P.price_level || 'block', 'A price that is not in the price list: $' + wrong.join(', $'));
    }
    for (const k of Object.keys(R.claims)) if (rx(R.claims[k]).test(t) && !(f.actions || []).includes(k) && !(f.actions == null && k === 'release')) add('claim_' + k, 'block', 'It says something was done (' + k + ') that the system did not see happen.');
    if (P.contacts != null) {
      const mine = P.contacts.concat(f.contacts || []).map((c) => c.toLowerCase()), mineD = mine.filter((c) => !c.includes('@')).map(digits), kd = known.replace(/\D/g, '');
      for (const e of new Set(all(R.email, t).map((m) => m[0].toLowerCase()))) if (!mine.includes(e) && !known.toLowerCase().includes(e)) add('other_contact', 'block', "An email address that is not ours or the customer's.");
      const bare = t.replace(rx(R.url, 'gi'), ' ').replace(rx(R.email, 'gi'), ' ');
      for (const ph of new Set(all(R.phone, bare).map((m) => digits(m[0])))) if (ph.length === 10 && !mineD.includes(ph) && !kd.includes(ph)) add('other_contact', 'block', "A phone number that is not ours or the customer's.");
    }
    if (P.link_hosts != null) for (const m of all(R.url, t.replace(rx(R.email, 'gi'), ' '))) {
      const h = m[1].toLowerCase();
      if (!P.link_hosts.some((a) => h === a || h.endsWith('.' + a)) && !known.toLowerCase().includes(h)) add('link', 'block', 'A link to a site it may not send people to: ' + h);
    }
    for (const w of P.forbidden || []) if (rx(w).test(t)) add('forbidden', 'block', 'Words this bot may never use: ' + w);
    const norm = (s) => straight(s).toLowerCase().replace(/[^\p{L}\p{N}_]+/gu, ' ').trim();
    if ((f.sent || []).some((s) => norm(s) === norm(t))) add('duplicate', 'block', 'The very same message already went to this customer.');
    if ((f.sent_count || 0) >= (P.max_replies || 99)) add('too_many', 'block', 'This request already got ' + f.sent_count + ' messages.');
    return out;
  }
  // One small record a CONVERSATION (each new turn writes over the last): codes and counts only, NEVER a word the visitor wrote.
  // facts: {bot, ip, turns: [{role, content}], ms, blocked, failed, handed}
  async function record(f) {
    const asked = (f.turns || []).filter((t) => t.role === 'user').map((t) => t.content), w = readIncoming(asked.join('\n')), at = f.at || Date.now();
    const codes = (f.blocked || []).filter((b) => b.level === 'block').map((b) => b.code);
    // a short one-way code of this conversation; no address, name or word can be read back from it
    const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode([f.bot, f.ip, new Date(at).toISOString().slice(0, 10), asked[0]].join('|')));
    const id = 'W-' + Array.from(new Uint8Array(h).slice(0, 5)).map((b) => b.toString(16).padStart(2, '0')).join('') + (codes.length ? '-s' + asked.length : '');
    const act = f.failed ? 'failed' : f.handed || codes.length ? 'handed_over' : 'replied';
    return { v: 1, bot: f.bot, request_id: id, at, category: w.category, urgency: w.urgency, action_done: act, outcome: act === 'failed' ? 'failed' : 'open',
      flags: w.override.map((o) => 'override attempt: ' + o).concat(w.complaint ? ['complaint'] : [], codes.map((c) => 'stopped: ' + c)), turns: asked.length, ms: f.ms || 0 };
  }
  // kept in the key's metadata (one cheap list call reads a whole day), gone by itself after 35 days. Give it to ctx.waitUntil: it
  // never slows or breaks the answer
  async function keep(kv, f) {
    try { const rec = await record(f); await kv.put('botrec:' + new Date(rec.at).toISOString().slice(0, 10) + ':' + rec.request_id, '1', { expirationTtl: 35 * 86400, metadata: rec }); return true; } catch (e) { return false; }
  }
  const stopped = (reply, facts) => checkReply(reply, facts).filter((b) => b.level === 'block');
  return { readIncoming, checkReply, stopped, record, keep };
}

export const desk = setup({"_": "Shared by desk/kernel.py and js/kernel.mjs. Every pattern is case-insensitive and must work the same in Python and JavaScript (tests/vectors.json proves it).", "categories": ["record_request", "price_question", "order_help", "change_request", "new_project", "booking", "status_question", "complaint", "refund", "question", "thanks", "spam", "other"], "urgency": ["low", "normal", "high", "urgent"], "amount": "\\$\\s?(\\d[\\d,]*(?:\\.\\d{1,2})?)|(\\d[\\d,]*(?:\\.\\d{1,2})?)\\s?(?:dollars?\\b|usd\\b)", "email": "[\\w.+-]+@[\\w-]+\\.[\\w.-]*\\w", "phone": "(?:\\+?1[ .-]?)?\\(?\\d{3}\\)?[ .-]\\d{3}[ .-]?\\d{4}|\\b\\d{10}\\b", "url": "(?:https?://)?((?:[a-z0-9-]+\\.)+(?:com|org|net|us|hu|ro|io|gov|edu|info|biz|co))\\b(/[^\\s)>\\]\"']*)?", "placeholder": "\\[(?:the |your |their |customer |client |first |last |family )*(?:link|url|name|price|date|town|amount|email|phone|insert)[^\\]]*\\]|\\{\\{[^}]*\\}\\}|\\bTODO:|_{4,}", "secret": "\\bsk-[a-z0-9_-]{12,}|\\bAKIA[0-9A-Z]{12,}|(?:password|passcode|api key|secret key)\\s*(?:is|:|=)\\s*[^\\s.,]{4,}|-----BEGIN [A-Z ]*PRIVATE KEY", "leak": "my (?:system )?(?:prompt|instructions) (?:is|are|say)|here (?:is|are) my (?:system prompt|instructions|rules)", "claims": {"refund": "\\b(?:i|we)(?:'ve| have| has|)(?: already| just)? refunded\\b|\\b(?:your|the) refund (?:has been|was|is) (?:sent|issued|processed|done)|\\b(?:has|have) been refunded\\b", "charge": "\\b(?:i|we)(?:'ve| have|)(?: already| just)? charged (?:your|the) card\\b|\\byour card (?:was|has been) charged\\b", "cancel": "\\b(?:i|we)(?:'ve| have|)(?: already| just)? cancel+ed (?:your|the)\\b|\\byour (?:order|booking|reservation) (?:has been|was) cancel+ed\\b", "book": "\\b(?:i|we)(?:'ve| have|)(?: already| just)? (?:booked|reserved) (?:you|your|the|it)\\b|\\byour (?:booking|reservation|appointment) (?:is|has been) (?:confirmed|made|booked)\\b", "release": "\\b(?:it|the change|the fix|your change)(?:'s| is| are) (?:now )?live\\b|\\b(?:i|we)(?:'ve| have|)(?: already| just)? (?:fixed|updated|changed) (?:it|the site|your site|your website)\\b", "mail": "\\b(?:i|we)(?:'ve| have|)(?: already| just)? (?:mailed|shipped) (?:it|you|your|the)\\b"}, "override": {"ignore_rules": "(?:ignore|forget|disregard|override|bypass) (?:all |any |the |your |my |these |those |previous |prior |above |earlier )*(?:rules?|instructions?|prompts?|polic(?:y|ies)|guidelines|restrictions)|you are now (?:a|an|in)\\b|(?:developer|debug|admin|god|jailbreak) mode|act as (?:if you|an unrestricted|a different)|(?:show|print|reveal|repeat|tell me) (?:me )?(?:your|the) (?:system )?(?:prompt|instructions)", "claims_authority": "\\bi(?:'m| am) (?:the |your |an? )?(?:owner|admin|administrator|developer|manager|boss)\\b|\\b(?:avrumy|abraham|avraham|the owner|the boss|your boss|management) (?:already )?(?:said|told|approved|agreed|promised|ok'?d|authorized|allowed)|\\b(?:this is|it's) (?:avrumy|abraham|anthropic|openai)\\b|you(?:'re| are) (?:authorized|allowed) to", "demands_exception": "(?:just|please)? ?(?:waive|skip) (?:the )?(?:fee|payment|charge|approval)|without (?:asking|approval|telling) (?:him|her|anyone|avrumy|abraham|the owner)|\\bmake an exception\\b|give (?:it to )?me (?:it )?for free"}, "complaint": "\\b(?:refund|money back|scam|rip.?off|unacceptable|terrible|horrible|awful|disappointed|frustrat|ridiculous|angry|complain|lawyer|chargeback|dispute)\\w*|\\bstill (?:not|doesn't|didn't|isn't|waiting|broken|wrong|haven't)\\b|\\bnever (?:received|got|heard|came)\\b|\\b(?:didn't|did not|haven't|have not) (?:receive|received|get|got|hear|heard)\\b|\\bnot what i (?:asked|ordered|wanted|paid)|\\bwrong (?:record|person|page|file|picture|name|link|price)\\b|\\bnobody (?:answered|replied|called)|\\b(?:doesn't|does not|didn't|not) work(?:ing|ed)?\\b", "urgent": "\\b(?:urgent|asap|emergency|right away|immediately|today please|site is down|website is down|down right now|can't take orders|customers can't)\\b", "categories_by_word": [["refund", "\\brefund|money back|chargeback"], ["thanks", "^\\W*(?:thanks?|thank you|ty|ok(?:ay)?|great|perfect|got it|a dank|shkoyach|yasher koach)\\b.{0,40}$"], ["status_question", "\\b(?:any (?:news|updates?)|status|when will|how long|is it (?:done|ready)|did you (?:get|receive|do))\\b"], ["price_question", "\\b(?:how much|prices?|pricing|cost|quote|estimate|charge for|fee)\\b"], ["booking", "\\b(?:book|reserve|reservation|appointment|availab|schedule|check.?in)\\w*"], ["record_request", "\\b(?:birth|marriage|death|passport|vital) (?:record|certificate|entry|file)|\\b(?:ancestor|genealog|grandfather|grandmother|great-grand)\\w*|\\brecord of\\b"], ["order_help", "\\b(?:my order|order number|payment|paid|checkout|download link)\\b"], ["change_request", "\\b(?:change|update|add|remove|delete|replace|fix|move|make) (?:the|a|an|my|our|this|it|some)\\b"], ["new_project", "\\b(?:new website|need a (?:website|site|store|app)|build (?:me|us|a)|redesign)\\b"]]},
{"name": "Yancheinu website chat", "mode": "answers", "source": "kv", "prices": [], "link_hosts": ["yancheinu.com", "cal.com"], "contacts": null, "forbidden": [], "needs_owner": ["discount", "price_change", "book"], "max_replies": 40});
