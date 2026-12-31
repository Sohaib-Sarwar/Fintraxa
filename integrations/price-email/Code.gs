/**
 * Fintraxa fund prices. Runs every hour in a Gmail that only receives the fund managers' forwarded price emails.
 * It reads those emails (read-only) and sends their price rows to Fintraxa. It cannot send, change or delete mail.
 *
 * First time: choose "setup" above, press Run, and allow the permissions.
 * To stop: Triggers (clock icon) > delete the trigger.
 */
var FINTRAXA = 'https://qrekpudclwesajfhrokv.supabase.co/functions/v1/price-email';
var PRICE_EMAILS = 'newer_than:4d {from:ublfmfundprices@ublfunds.com from:newsletters@almeezangroup.com from:no-reply@nbpfunds.net}';
var PRICE_SUBJECT = /^(UBL Fund Prices|Fund Prices and Performance|NBP Fund Management Limited NAV)/i;

function setup() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('readPrices').timeBased().everyHours(1).create();
  testConnection();
  readPrices();
}

/** Checks that Fintraxa accepts this account. Sends no email data and saves nothing. */
function testConnection() {
  var res = post({ from: 'connection-test' });
  if (res.getResponseCode() !== 200) throw new Error('Not connected: ' + res.getResponseCode() + ' ' + res.getContentText().slice(0, 300));
  console.log('Connected to Fintraxa.');
}

function post(mail) {
  return UrlFetchApp.fetch(FINTRAXA, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify(mail), muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + ScriptApp.getIdentityToken() },
  });
}

function readPrices() {
  var store = PropertiesService.getScriptProperties();
  var done = JSON.parse(store.getProperty('done') || '[]');
  var list = (Gmail.Users.Messages.list('me', { q: PRICE_EMAILS, maxResults: 30 }).messages || []).reverse();
  var problems = [];
  list.forEach(function (m) {
    if (done.indexOf(m.id) >= 0) return;
    try {
      var mail = readMail(m.id);
      if (PRICE_SUBJECT.test(mail.subject)) {
        var res = post(mail);
        var out = res.getContentText().slice(0, 1500);
        console.log(mail.subject + ' > ' + res.getResponseCode() + ' ' + out);
        if (res.getResponseCode() !== 200) { problems.push(mail.subject + ': ' + out); return; } // tried again next hour
        var answer = JSON.parse(out);
        if (answer.dry) return; // trial run: read again once Fintraxa saves prices
        if (answer.status !== 'ok' && answer.status !== 'ignored') problems.push(mail.subject + ': ' + out);
      }
      done.push(m.id);
    } catch (e) { problems.push(m.id + ': ' + e.message); }
  });
  store.setProperty('done', JSON.stringify(done.slice(-120)));
  // A failed run makes Google email this account a notice.
  if (problems.length) throw new Error('Fund prices need a look: ' + problems.join(' | '));
  console.log('Checked ' + list.length + ' emails.');
}

function readMail(id) {
  var payload = Gmail.Users.Messages.get('me', id, { format: 'full' }).payload;
  var header = function (name) {
    var h = payload.headers.filter(function (x) { return x.name.toLowerCase() === name; })[0]; // the first is the newest
    return h ? h.value : '';
  };
  var html = bodyOf(payload, 'text/html');
  return {
    from: header('from'), subject: header('subject'), auth: header('authentication-results'),
    rows: rowsOf(html), notes: textOf(html).match(/(\*+\s*Applicable for|Unit Prices as on)\s+[A-Za-z]+ \d{1,2}, ?\d{4}/gi) || [],
  };
}

function bodyOf(part, type) {
  if (part.mimeType === type && part.body && part.body.data) {
    var d = part.body.data;
    return Utilities.newBlob(typeof d === 'string' ? Utilities.base64DecodeWebSafe(d) : d).getDataAsString('UTF-8');
  }
  return (part.parts || []).reduce(function (found, p) { return found || bodyOf(p, type); }, '');
}

/** Table rows as cells, keeping empty cells. Only rows with a heading or a price are sent. */
function rowsOf(html) {
  return html.split(/<\/tr\s*>/i).map(function (chunk) {
    var at = chunk.toLowerCase().lastIndexOf('<tr');
    if (at < 0) return [];
    return (chunk.slice(at).match(/<t[dh]\b[\s\S]*?(?=<t[dh]\b|$)/gi) || []).map(function (c) { return textOf(c).slice(0, 200); });
  }).filter(function (r) {
    var line = r.join(' ');
    return r.length > 1 && (/\d\.\d{2,4}\b/.test(line) || /\b(offer|repurchase|redemption|fund name)\b/i.test(line));
  });
}

function textOf(html) {
  return html.replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ').replace(/[\r\n\t]+/g, ' ').replace(/<(br|\/p|\/div)\b[^>]*>/gi, '\n').replace(/<[^>]*>/g, '')
    .replace(/&nbsp;|&#160;/gi, ' ').replace(/&amp;/gi, '&').replace(/&#8211;|&ndash;/gi, '-').replace(/&#39;|&rsquo;|&#8217;/gi, "'")
    .replace(/[ \u00a0]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n+/g, '\n').trim();
}
