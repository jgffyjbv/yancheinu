/* botsignals.js — extra spam signals for public forms, shared across the fleet (master copy:
   ~/Developer/tools/formspam/botsignals.js; each site carries its own copy). Nov 25 2026.

   Why: between Sep 22 and Nov 25 2026 the bhwebs.com form emailed 46 junk inquiries that the older
   rules scored 0-2 (form-blast bot: glued name, a famous brand as the business, keyboard gibberish,
   telegra.ph links, price probes in 25 languages; plus hand-sent sales pitches).

   It only ADDS to a site's own scorer:  for (const [n, why] of botSignals({...})) add(n, why);
   Every field is optional:  { name, email, phone, business, text, site }   (text = message + notes)

   Kept deliberately mild, because these sites belong to clients:
   - Hebrew / Yiddish is never a signal. No phone-shape rule (foreign numbers are welcome).
   - A famous brand typed as the business is only +2: a real Amazon or Tesla manager must still get through.
   - A sales pitch needs THREE different pitch phrases to be parked by itself (two = +1).
   - Spanish, French, German, Italian, Portuguese and Polish price words are not price probes. */

export const BLOCKED_NAMES = ["robertrag", "roberttrag", "robertwized", "roberttorma", "robertdeesk", "carlosmib", "larrytiz",
  "samuelrar", "charlestwipt", "davidjer", "justinspeme", "jimmysmeal", "andrewfab", "arturoweata", "seregag"];
const BLOCKED_PHONES = ["913340073326"];
const BLOCKED_HOSTS = /(^|[\/.@])(webgrity\.net|webgrityworks\.com|fixmyvibecodes\.com|thelogodesignspro\.com|designgratuit\.com)\b/i;

const BOT_BRANDS = /^(google|apple|fbi|wall?mart|aliexpress|nokia|microsoft|amazon|meta|facebook|tesla|netflix|samsung)$/i;

const BOT_FIRST = /^(robert|james|john|david|michael|william|richard|joseph|thomas|charles|mark|paul|george|kevin|brian|edward|jason|eric|steven|frank|henry|peter|daniel|carlos|larry|samuel|justin|jimmy|andrew|arturo|anthony|donald|kenneth|ronald|timothy|jeffrey|ryan|jacob|gary|nicholas|stephen|jonathan|scott|brandon|benjamin|gregory|alexander|patrick|jack|dennis|jerry|tyler|aaron|jose|adam|nathan|douglas|zachary|walter|kyle|harold|carl|jeremy|keith|roger|gerald|ethan|arthur|terry|christian|sean|lawrence|austin|jesse|dylan|bryan|billy|bruce|albert|willie|gabriel|logan|alan|juan|wayne|roy|ralph|randy|eugene|vincent|russell|louis|philip|bobby|johnny|bradley|mario|victor|oscar|martin|travis|marcus|leonard|stanley|manuel|ernest|shawn|clarence|rafael|howard)([a-z]{3,})$/;
const REAL_TAIL = /^(son|sen|ston|stone|ton|s|es|kins|ley|ovit[sz]|owit[sz]|ovic[sz]?|owic[sz]|ovich|ovitch|owitch|owski|ewski|ovsky|owsky|off|enko|escu|elli|etti|ini|ino|kson|ksen|berg|burg|man|mann|sky|ski|ian|ina|ine|ette|etta|tte|tta|otta|ella|elle|ello|ito|ita|ius|iel|ael|lin|lyn|een|ene|isle|ham|stein|baum|feld|field|ville|wood|worth|furter|ing|ington|land|ford|wick|well|dale|ridge|more)$/;

const PRICE_WORDS = /(?<![\p{L}])(pretium|prezo|präis|prezioa|harga|fiyat|qiymət\p{L}*|verð|kumukūʻai|ọnụahịa|hinta\p{L}*|kainą|árát|giá|presyo|çmimin|cijenu|phraghas|eisiau gwybod)(?![\p{L}])/iu;
const LATIN_BOT = /\b(ego volo|volo scire|vestri pretium|quaeso|gratias)\b/i;

const SPAM_LINK = /\b(telegra\.ph|graph\.org|t\.me|u\.to|bit\.ly|tinyurl\.com|cutt\.ly|is\.gd|rb\.gy|clck\.ru|goo\.su|shorturl\.at|ow\.ly|rebrand\.ly)\//i;

const PITCH = [
  /\bfree trial\b|\bduring the trial\b|\btry our service\b/i,
  /\bno[- ]obligation\b|\bat no cost\b|\bcomplimentary\b/i,
  /\b(we|i)(['’]d| would) love to (introduce|show you|share|offer|help you)\b/i,
  /\bwe(['’]re| are| will) (offering|offer you)\b|\bspecial offer\b|\blimited[- ]time offer\b|\b\d+ (months?|days?|hours?) (of )?(no obligation )?free\b/i,
  /\bour service (helps|lets|allows|can)\b|\bour (platform|agency)\b|\bteam of expert\b/i,
  /\b(helps?|helping) (businesses|companies|agencies|brands)\b/i,
  /\bai[- ]powered\b|\bproduction[- ]ready\b|\bvibe cod/i,
  /\bbusiness development (manager|executive)\b|\bwhite[- ]label\b|\boutsourc|\boffshore\b|\bback ?end support team\b/i,
  /\blogo design|\bweb(site)? (design|development) (agenc|houses?|compan)|\bredesign (and|or) refresh\b|\bredesign your\b|\byour (website|site)['’]?s? (seo|ranking|traffic|design|speed)\b/i,
  /\bthrough (contact|feedback|communication) forms?\b|\bwebsite (owners|operators)\b|\b[\d,.]+ ?(million )?messages\b|\bbusiness (messaging|communications)\b/i,
  /\bunsubscribe\b|\bopt[- ]out\b|\bnot interested\b/i,
  /\bguest post|\bbacklink|\blink exchange\b|\bsponsored post\b|\bdomain authority\b/i,
  /\bdirectory (connecting|of|listing)\b|\bget listed\b|\blist your (business|agency|company)\b/i,
  /\b(telegram|whatsapp) ?[-–:] ?https?:/i,
  /\byour (agency|domain)\b|\b(came across|noticed) your (website|site|business|company)\b|\bfound your site and\b/i,
  /\bfree (visibility|seo|website|site|code|ai[- ]code)[- ]?(health )?(check|audit|report|analysis)\b/i,
  /\blove the opportunity\b|\bbook a time\b|\bcalendly\.com\b/i,
];

export function gibberish(text) {
  /* keyboard mash, not long real words: a 12+ letter word counts only when it leans on the mash letters
     ("uwqduiqwhfqefhwduhwfe"), has a q with no u after it, or 6+ consonants in a row. Two such words = gibberish.
     "Neurodevelopmental evaluation ... characteristically" and "telecommunications electromechanical" stay clean. */
  const words = String(text || "").split(/\s+/).map((w) => w.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, ""))
    .filter((w) => /^[A-Za-z]{12,}$/.test(w));
  const mash = words.filter((w) => (w.match(/[wqjkhfuy]/gi) || []).length / w.length >= 0.45
    || /q[^u]/i.test(w) || /[bcdfghjklmnpqrstvwxz]{6,}/i.test(w)).length;
  return mash >= 2;
}

/* returns [[points, reason], ...]; never throws.
   already = the reasons the site's own scorer has given so far (so a name is not counted twice). */
export function botSignals(f, already) {
  const out = [];
  try {
    f = f || {};
    const prior = (Array.isArray(already) ? already.join(" ") : String(already || "")).toLowerCase();
    const had = (re) => re.test(prior);
    const add = (n, why) => out.push([n, why]);
    const name = String(f.name || "").trim();
    const business = String(f.business || "").trim();
    const text = String(f.text || "");
    const all = [name, business, text].filter(Boolean).join(" ");

    const letters = name.toLowerCase().replace(/[^a-z]/g, "");
    if (letters && BLOCKED_NAMES.indexOf(letters) !== -1) add(10, "blocked-name");
    const digits = String(f.phone || "").replace(/\D/g, "");
    if (digits && BLOCKED_PHONES.indexOf(digits) !== -1) add(10, "blocked-phone");
    if (/^test(?:\s+(?:user|test))?$/i.test(name) && digits === "79990000000") add(10, "test-form-probe");
    if (BLOCKED_HOSTS.test([f.email, f.site].filter(Boolean).join(" "))) add(10, "blocked-sender");

    if (BOT_BRANDS.test(business) && !had(/brand/)) add(2, "brand-as-business");
    if (/^[A-Za-z]+$/.test(name)) {
      const m = BOT_FIRST.exec(name.toLowerCase());
      if (m && !REAL_TAIL.test(m[2]) && !had(/glued|run-on|bot-name/)) add(2, "bot-glued-name");
    }

    if (PRICE_WORDS.test(all) || LATIN_BOT.test(all)) add(4, "price-probe");
    if (/[A-Z]{5,}\d{4,}[A-Z]{4,}/.test(all)) add(4, "keyboard-digits");
    else if (gibberish(text) || gibberish(name)) add(4, "gibberish-words");

    if (SPAM_LINK.test(all)) add(3, "spam-link-host");
    if (/<a\s+href|\[url=|\[link=/i.test(all)) add(4, "html-link");

    let pitch = 0;
    for (const re of PITCH) if (re.test(all)) pitch++;
    if (pitch >= 3) add(3, "sales-pitch"); else if (pitch === 2) add(1, "pitch-words");

    const mail = String(f.email || "");
    if (/^(no[._-]?reply|donotreply)/i.test(mail)) add(3, "no-reply-address");
    if (/@(nolettersbox|notlettersmail|lettersboxmail)\./i.test(mail)) add(3, "throwaway-address");
  } catch (e) { /* a scoring problem must never stop a real message */ }
  return out;
}

export const botPoints = (f) => botSignals(f).reduce((n, p) => n + p[0], 0);
