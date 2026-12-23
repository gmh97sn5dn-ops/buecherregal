'use strict';
/* ---------- Genre ---------- */
// [Name, Muster, Art: f = Belletristik, n = Sachbuch, a = beides, Sachgruppen der DNB]
const GENRES = [
  ['Kinder & Jugend', /kinder|jugendb|jugendlit|bilderb|erstles|märchen/i, 'a', c => c === 'K'],
  ['Krimi & Thriller', /krimi|thriller|spionage/i, 'f'],
  ['Fantasy & Science-Fiction', /fantasy|science.?fiction|phantasti|fantastische lit/i, 'f'],
  ['Historischer Roman', /histor\S* (kriminal)?roman|hist\. roman/i, 'f'],
  ['Comic & Manga', /comic|manga|cartoon|graphic novel/i, 'a', c => c === '741.5'],
  ['Humor & Satire', /humor|satire|kabarett|mundart|kolumne/i, 'a'],
  ['Lyrik & Theater', /lyrik|gedicht|dramatik|drama\b|theater/i, 'a'],
  ['Erzählungen', /erzählung(en)?\b|novelle|kurzgeschichte|anthologie|short stories/i, 'f'],
  ['Klassiker', /klassiker|vor 1945/i, 'f'],
  ['Biografie', /biogra(ph|f)|memoiren|erinnerungen|tagebuch/i, 'a'],
  ['Reise', /reise|^führer$|\nführer(\n|$)|travel/i, 'n'],
  ['Kochen & Genuss', /koch(buch|en)|backen|essen|trinken|getränke|cooking/i, 'n', c => c === '640'],
  ['Kunst & Kultur', /kunst|bildband|fotogra|architektur|ausstellung|museum|musik|film|\bart\b/i, 'n', c => /^7([0-8]|91|92)/.test(c)],
  ['Sport & Hobby', /sport|hobby|handarbeit|basteln|spiele/i, 'n', c => /^79[03-9]/.test(c)],
  ['Gesundheit & Ratgeber', /gesundheit|ratgeber|lebenshilfe|medizin|ernährung|psychologie|self-help/i, 'n', c => c === '610' || c === '150'],
  ['Natur & Wissenschaft', /naturwiss|technik|garten|tiere|pflanzen|science|nature/i, 'n', c => /^(5|0?0[04]|6[023569])/.test(c)],
  ['Philosophie & Religion', /philosoph|religion|theolog/i, 'n', c => /^[12]/.test(c) && c !== '150'],
  ['Geschichte', /geschichte|history|zeitzeugen/i, 'n', c => /^9([034-9])/.test(c) && c !== '910'],
  ['Politik & Gesellschaft', /politik|gesellschaft|wirtschaft|soziolog|recht\b|political|social|business/i, 'n', c => /^3/.test(c)],
  ['Sprache & Lernen', /wörterbuch|sprachkurs|lehrbuch|schulbuch|schule|grammatik|language/i, 'n', c => c === 'S' || /^4/.test(c)],
  ['Fremdsprachig', /(franz|kroat|engl|ital|span)\S*\.? literatur$/i, 'a'],
  ['Roman', /roman\b|erzählende literatur|belletristi|fiktional|fiction/i, 'f', c => c === 'B'],
  ['Sachbuch', /sachb|nonfiction/i, 'n']
];
function genreOf(text, codes = []) {
  if (codes.some(c => /^91[0-9]/.test(c))) codes = codes.filter(c => c !== '900'); // „900, 910“ = Geografie/Reise
  const fic = codes.includes('B') || /roman\b|belletristi|fiktional|erzähl|novelle|krimi|(^|\n)fiction/i.test(text),
    hit = [];
  for (const [n, re, kind, code] of GENRES) {
    if ((kind === 'f' && !fic) || (kind === 'n' && fic)) continue;
    if ((n === 'Roman' || n === 'Sachbuch') && hit.length) continue;
    if (re.test(text) || (code && codes.some(code))) hit.push(n);
  }
  return hit.slice(0, 2).join(', ');
}
// Schlagworte der polnischen Nationalbibliothek -> Genres der App
const GENRES_PL = [
  ['Kinder & Jugend', /dziec|młodzież|baśń|baśni|bajk/i, 'a'],
  ['Krimi & Thriller', /krymina|thriller|sensac|szpieg/i, 'a'],
  ['Fantasy & Science-Fiction', /fantas|science.?fiction|horror/i, 'a'],
  ['Historischer Roman', /powieść histor/i, 'a'],
  ['Comic & Manga', /komiks(?!y i książki obraz)|manga/i, 'a'],
  ['Humor & Satire', /humor|satyr|felieton|anegdot/i, 'a'],
  ['Lyrik & Theater', /poezja|wiersz|fraszk|liryk|dramat|poemat/i, 'a'],
  ['Erzählungen', /opowiadani|nowel/i, 'a'],
  ['Biografie', /biogra|pamiętnik|wspomnie|dziennik/i, 'a'],
  ['Kochen & Genuss', /kuchar|kulinar|gastronom/i, 'n'],
  ['Reise', /przewodnik (tur|po)|przewodnik$|podróż|turyst/i, 'n'],
  ['Kunst & Kultur', /album|sztuk|architekt|muzyk|fotogra|film|wystaw|teatr/i, 'n'],
  ['Sport & Hobby', /sport|hobby|rękodzie|gry i zabaw/i, 'n'],
  ['Gesundheit & Ratgeber', /poradnik|medycyn|psycholog|zdrow/i, 'n'],
  ['Philosophie & Religion', /religi|teolog|filozof|modlit|biblia|kazani|katechiz/i, 'n'],
  ['Geschichte', /histori|archeolog/i, 'n'],
  ['Politik & Gesellschaft', /polity|socjolog|społecz|gospodar|ekonom|prawo|zarządz|wojskow|etnolog/i, 'n'],
  [
    'Natur & Wissenschaft',
    /przyrod|biolog|technik|inżynier|informatyk|matemat|fizyk|chemi|rolnic|ogrod|zoolog|botani|astronom|geogr|środowisk|zwierzęt/i,
    'n'
  ],
  ['Sprache & Lernen', /słownik|podręcznik|językozn|dydaktycz|edukac|rozmówki/i, 'n'],
  ['Roman', /powieś|proza|romans|saga/i, 'a'],
  ['Sachbuch', /nauk|opracow|reporta|literatura faktu|monogra|esej|publicyst|informacyj|encyklop|popularne|literaturozn/i, 'n']
];
function genrePl(text) {
  const kw = String(text || '').split('|'),
    fic = /powieś|opowiad|nowel|proza/i.test(text),
    hit = [];
  for (const [n, re, kind] of GENRES_PL) {
    if ((kind === 'n' && fic) || ((n === 'Roman' || n === 'Sachbuch') && hit.length)) continue;
    if (kw.some(k => re.test(k.trim()))) hit.push(n);
  }
  return hit.slice(0, 2).join(', ');
}
const genreFromNote = note => {
  const p = String(note || '').split(' · ');
  return /^Nr\. /.test(p[0]) && p[1] && !/^(Taschenbuch|Marcel|Großdruck|Nr\.)/.test(p[1]) ? genreOf(p[1]) : '';
};
