# GymLog Pro — Jurnal de Sală & Analiză Progres

Aplicație web pentru antrenamentul cu greutăți: jurnal rapid tip tabel, cronometru de pauză, analiză vizuală a progresului, profil biometric și cont opțional, sincronizat între dispozitive.
Proiect pentru disciplina **Tehnologii de Programare în Internet (TPI)** — tema *„Claude AI and web development”*.

> Stack: **HTML5 + Tailwind CSS (CDN) + Chart.js (CDN) + Vanilla JavaScript modular + Firebase (Auth + Firestore)**. Fără framework și fără build.

**Aplicația online:** <https://ionescuandrei1409.github.io/gymlog-pro/>. Deschide link-ul pe telefon, intră ca invitat sau fă-ți cont, apoi instalează aplicația. După instalare merge și fără internet.

<img src="icons/qr.png" alt="Cod QR către aplicația online" width="160">

---

## Cum rulezi aplicația

1. **Dublu-click pe `index.html`.** Merge în Chrome, Edge sau Firefox, direct din fișier (`file://`), în modul invitat.
2. Pe link-ul online, la prima deschidere apare ecranul **Bine ai venit**, cu trei variante:
   - **Intră în cont / Cont nou**, cu email și parolă;
   - **Continuă cu Google**;
   - **Continuă ca invitat**: datele stau doar pe acest dispozitiv.
3. Orice profil nou, de invitat sau de cont, pornește **gol, doar cu cele 4 șabloane standard**. Istoricul real (9 antrenamente, 22 Sept – 20 Nov 2026) se încarcă din **Cont → Backup, import și export → Încarcă date reale**.
4. Totul se salvează automat: local (`localStorage`) și, dacă ești în cont, în cloud (Firestore). Pentru o copie de siguranță: **Cont → Datele tale: copie și import → Salvează o copie**.

**Animația de pornire** (un braț care ridică o ganteră, apoi logo-ul) apare doar când aplicația pornește de la zero: după ce a fost închisă complet sau într-o filă nouă de browser. Nu apare la reîncărcare sau la actualizarea automată. O atingere o sare.

**Fără internet?** Tailwind, Chart.js și Firebase se iau de pe CDN. Dacă CDN-ul nu răspunde, pagina folosește automat copiile locale din `js/vendor/`.

---

## Conturi și sincronizare (Firebase)

- **Autentificare:** email + parolă (cu „Am uitat parola”) sau Google. Contul se poate face oricând din pagina **Cont**.
- **Username unic:** se alege la crearea contului (3–20 caractere: litere mici, cifre, „.” și „_”). Disponibilitatea se verifică pe loc. Conturile mai vechi, fără username, îl aleg la prima logare. După logare apare un salut scurt: „Salut, *username*! Gata pentru antrenamentul de azi?”.
- **Parolă:** minim 8 caractere, cu litere și cifre. La crearea contului se trimite și un email de confirmare a adresei.
- **Datele unui cont se afișează doar după verificarea sesiunii** de către Firebase. Cât timp e deschis ecranul de logare, aplicația din spate e goală și nu poate fi accesată nici cu tastatura.
- **Invitat:** datele rămân doar în browserul respectiv și nu se urcă niciodată automat într-un cont.
- **Offline-first:**
  - aplicația salvează întâi local;
  - când există internet, urcă în Firestore doar ce s-a schimbat;
  - la conflict câștigă modificarea mai nouă;
  - ștergerile se propagă și ele.
- **Pe alt dispozitiv:** te loghezi cu același cont și primești antrenamentele, profilul și setările. Modificările apar fără reîncărcare.
- **Ieșire din cont:** se șterge doar copia locală a contului. Datele rămân în cloud.
- **Structura în Firestore:**
  - `users/{uid}` conține profilul, șabloanele, cântăririle, măsurătorile și setările;
  - `users/{uid}/workouts/{id}` conține câte un document pentru fiecare antrenament;
  - `users/{uid}/account/profile` conține username-ul;
  - `usernames/{username}` rezervă numele, ca să fie unic.
- **Reguli de securitate:** sunt în fișierul [`firestore.rules`](firestore.rules). Se lipesc în **Firebase Console → Firestore Database → Rules → Publish**.
  - fiecare cont citește și scrie doar propriile date;
  - serverul validează forma documentelor: câmpuri permise, tipuri, lungimi maxime, ID-uri sigure;
  - un username se poate rezerva o singură dată, doar de proprietarul lui, și doar odată cu profilul;
  - orice altceva e refuzat.
- Configurarea proiectului Firebase este în `js/firebase-config.js`. Cheia `apiKey` de acolo e publică prin design; protecția vine din reguli. Modul invitat nu încarcă deloc Firebase.

---

## Pe telefon, ca aplicație care merge fără internet (PWA)

Aplicația e o **PWA**. O deschizi o singură dată de pe link-ul `https` și o instalezi pe ecranul principal. Apoi pornește cu iconiță proprie, pe tot ecranul, **fără internet**.

- **Android (Chrome):** deschide link-ul → **⋮ → Instalează aplicația**. Sau, din aplicație: **Cont → Aplicație pe telefon → Instalează aplicația**.
- **iPhone (Safari):** deschide link-ul → **Partajează → Adaugă pe ecranul principal**.

**De știut:**
- Ca invitat, ce notezi pe telefon rămâne **doar pe telefon**. Cu cont, datele se sincronizează și între dispozitive.
- Pe iPhone, aplicația instalată are datele ei, separate de Safari. Instaleaz-o întâi, apoi notează în ea (sau intră în cont).
- După o actualizare publicată, aplicația **se actualizează singură**: verifică la deschidere, la revenirea în ea și la 15 minute, apoi se reîncarcă doar când nu scrii, nu merge cronometrul și nu e deschisă o fereastră. La fiecare versiune publicată trebuie crescute `VERSION` din `sw.js` și `APP_VERSION` din `js/app.js`.
- Deschiderea directă a fișierului `index.html` din memoria telefonului nu merge: browserele de pe telefon blochează fișierele `css/` și `js/` de lângă el.

---

## Ce face

| Tab | Funcționalități |
|---|---|
| **Antrenament** | <ul><li>**săptămâna aceasta**: câte antrenamente ai făcut din obiectiv, cu zilele bifate. Obiectivul se schimbă apăsând „Obiectiv”; se numără fiecare antrenament, și cele peste obiectiv</li><li>**următorul antrenament**: mușchii lucrați, numărul de exerciții, durata estimată din antrenamentele tale, starea de refacere</li><li>4 șabloane de zi (Chest / Leg / Brațe + Umeri + Abd / Back) + șabloane proprii</li><li>antrenamentul are **pagina lui**, pe telefon și pe calculator, cu „← Antrenamente” (merge și butonul Înapoi)</li><li>tabel pe exerciții: Încălzire + Seria 1–3, cu `+ Adaugă serie`; pe telefon, câte o serie pe rând, cu loc pentru valori ca 102,5</li><li>zecimale cu virgulă sau punct (41,5 = 41.5); valorile imposibile sunt respinse</li><li>starea fiecărui exercițiu: Neînceput / Început / În lucru / Finalizat</li><li>**buton plutitor** către seria curentă, minimizabil într-o etichetă pe margine</li><li>**catalog de 119 exerciții** în 13 grupe musculare, cu denumiri în română și engleză; căutare în ambele limbi</li><li>salvarea se face din cardul de la finalul antrenamentului; tot ce completezi se păstrează automat</li><li>**„Ultima dată (20 Nov): încălzire 50×12 \| 120×12 …”** în capul fiecărui exercițiu</li><li>butonul **„Ca data trecută”**: completează doar căsuțele goale și nu bifează nimic</li><li>**pauză pe exercițiu** (60 / 90 / 120 / 180 s), ținută minte</li><li>**durata totală**: pornește singură la „Începe antrenamentul”, include pauzele, continuă și cu aplicația închisă și se salvează; ora de început se poate corecta. Dacă trec peste 2 ore fără nicio serie, întreruperea nu se numără</li><li>**sala** se alege o singură dată pe antrenament și se notează la toate exercițiile; un singur exercițiu se poate muta la altă sală din ⋯</li><li>**drop-set** nativ (`+ Drop-set`)</li><li>insigne live: `▲ +5 kg` / `= egal` / `Record!`</li><li>notițe rapide pe exercițiu și pe antrenament</li><li>**ținta de azi** prin progresie dublă, avertisment de stagnare, săptămână mai ușoară</li><li>**repetări în rezervă** (câte mai puteai face) pe serie, **superseturi**, trepte de încălzire, calculator de discuri, înlocuirea exercițiului, notă fixă, cronometru pentru plank</li></ul> |
| **Pauza dintre serii** | <ul><li>opțională: pornește singură la bifarea unei serii sau doar când o pornești tu</li><li>oprește / de la capăt / +15s / 60, 90 sau 120 s</li><li>un rând jos, deasupra meniului pe telefon și pe toată lățimea pe calculator; nu acoperă seriile</li><li>3 bipuri discrete (Web Audio) + vibrație</li></ul> |
| **Istoric** | <ul><li>**calendarul lunii**: zile colorate după tipul antrenamentului</li><li>click pe o zi → sare la antrenamentul respectiv</li><li>rezumatul lunii</li><li>antrenamente grupate pe luni, cu recorduri și durată</li><li>Editează / Repetă / Șterge</li><li>**imagine de distribuit** cu rezumatul antrenamentului, creată pe dispozitiv</li></ul> |
| **Progres** | <ul><li>total antrenamente, antrenamente pe săptămână, recorduri luna aceasta, cel mai mare progres</li><li>**evoluție pe exercițiu**: alegi exercițiul, perioada (**30 de zile / 3 luni / Tot**) și un singur indicator (**greutate / greutate maximă estimată / volum**); graficul are o singură axă, iar sub el (pe calculator, lângă el) stă concluzia în cuvinte, ultima dată, cel mai bun rezultat și schimbarea</li><li>**harta mușchilor**: refacere estimată și volum pe săptămână</li><li>**obiective** pe exerciții și recorduri pe număr de repetări</li><li>**istoricul recordurilor** la exercițiul ales</li><li>**Față de data trecută**</li><li>donut pe grupe musculare: Ultimul antrenament / 7 / 30 / 90 zile / Tot, pe grupe sau pe zone; numără doar seriile de lucru și arată ce grupe n-ai lucrat sau ai sărit</li><li>cât de des mergi la sală</li><li>recorduri recente</li></ul> |
| **Corp** | <ul><li>profil: sex, vârstă, înălțime, greutate, obiectiv, activitate</li><li>**IMC** cu bară colorată</li><li>**necesar caloric** + proteine</li><li>graficul greutății</li><li>**greutate țintă**: estimează când o atingi, în ritmul actual</li><li>**măsurători corporale**: talie, piept, braț, coapsă; lista e editabilă</li></ul> |
| **Cont** | <ul><li>**contul**: username, email, stare sincronizare, Sincronizează acum, Ieși din cont; ca invitat, „Intră în cont / Creează cont”</li><li>**Setări**, fiecare pe rândul ei, sau toate prin „Vezi toate”:</li><li>**Obiectiv și ajutor**: obiectiv săptămânal, ținta de azi, repetări în rezervă, ecran aprins, câte serii pe săptămână, săptămâna mai ușoară</li><li>**Pauza dintre serii**: pornește singură sau nu, durata, sunetul</li><li>**Antrenamentele tale**: numele, culoarea și exercițiile fiecărei zile</li><li>**Săli**</li><li>**Exercițiile mele**: redenumire, schimbarea grupei, ștergere (doar dacă nu e folosit)</li><li>**Datele tale: copie și import**: copie în fișier JSON, tabel CSV, import CSV cu previzualizare, Încarcă date reale, Șterge tot</li><li>**Aplicație pe telefon**: instalarea</li></ul> |

---

## Arhitectură

```
1_Aplicatie/                (repository-ul gymlog-pro)
├── index.html              structura paginii: animația de pornire, antet, navigație, secțiunile, cronometrul, scripturile
├── css/style.css           design system Dark Mode: tokenuri de culoare, fontul Archivo, componente, adaptare mobil
├── js/
│   ├── data.js             GymData    – exerciții, grupe, săli, 4 șabloane, istoricul real (9 sesiuni), măsurători implicite
│   ├── storage.js          GymStorage – localStorage pe profil (invitat / cont), validare, Export / Import JSON
│   ├── stats.js            GymStats   – calcule pure: PR-uri, istoric recorduri, comparații, rezumatul lunii, IMC, calorii, ETA țintă
│   ├── coach.js            GymCoach   – calcule pure: ținte, obiectiv săptămânal, durată estimată, stagnare, volum, refacere, încălzire, discuri, CSV
│   ├── visuals.js          GymVisuals – harta mușchilor și silueta zilei (SVG), imaginea de distribuit (canvas)
│   ├── charts.js           GymCharts  – graficele Chart.js (progres, donut, săptămânal, greutate + țintă, măsurători)
│   ├── firebase-config.js  configurarea proiectului Firebase
│   ├── auth-sync.js        GymSync    – logare (email, Google), sincronizare offline-first cu Firestore
│   ├── app.js              interfața: tab-uri, tabel, calendar, ecranul de bun venit, modale, evenimente
│   └── vendor/             copii locale Chart.js 4.6.1, Tailwind 4.3.5, Firebase 13.4.0 (pentru lucru offline)
├── sw.js                   service worker: salvează aplicația pe dispozitiv → merge fără internet (PWA)
├── manifest.webmanifest    nume, iconițe, culori → aplicația se poate instala pe telefon
├── icons/                  iconițele aplicației (violet #8B7CFF; 192, 512, 512 maskable, 180 pentru iPhone) + codul QR
├── firestore.rules         regulile de securitate Firestore (se publică din Firebase Console)
├── tests/                  teste automate: ui, layout, session, coach, coach-ui, update, rules, account
└── README.md
```

Prezentarea stă alături, în afara repository-ului:

```
2_Prezentare/
├── GymLog_Pro_Prezentare_TPI_v3.pptx   prezentarea (12 slide-uri + bibliografie, cu note pentru vorbitor)
├── PREZENTARE_NOTE.md                  notițe pentru slide-uri
└── screenshots_prezentare/             capture.js (Playwright, 7 capturi) + deck/ (generatorul prezentării)
```

Ordinea scripturilor contează: `data → storage → stats → coach → visuals → charts → firebase-config → auth-sync → app`.
- Fiecare modul e un IIFE care expune un singur obiect global.
- `stats.js` și `coach.js` nu ating DOM-ul, deci calculele pot fi testate separat (de exemplu în Node).
- `auth-sync.js` încarcă Firebase doar la logare.

---

## Testare

Testele automate sunt în `tests/` și rulează pe un server local, cu date de test. Nu ating datele reale și nici proiectul Firebase real.

| Fișier | Ce verifică | Cum rulează |
|---|---|---|
| `tests/ui.test.js` | logarea fără „flash”, sesiune falsă, zecimale și drop-set la 320 / 360 / 390 px, starea exercițiilor, butonul plutitor, navigarea pe telefon, recuperarea antrenamentului, salvarea, exercițiile proprii, graficul pe grupe, migrarea datelor vechi, import cu XSS, pagina Antrenament la 8 lățimi (320–1920 px), trecerea între secțiuni, animația de pornire, pagina Cont, avertizarea când salvarea nu merge | invitat, fără Firebase |
| `tests/layout.test.js` | așezarea în pagină la 320 / 360 / 390 px și pe calculator: butonul „Seria curentă” și cronometrul nu acoperă seriile, starea exercițiului, bara din rezumat, părțile restrânse din Progres, iconițele | invitat, fără Firebase |
| `tests/session.test.js` | sala aleasă o dată pe antrenament, durata totală și pauza dintre serii (cu ceasul paginii controlat de test), „Evoluție pe exercițiu”, termenii neexplicați din toate paginile, cheile acceptate de baza de date | invitat, fără Firebase |
| `tests/coach.test.js` | calculele din `coach.js` și `stats.js`: ținte, obiectivul săptămânal, durata estimată, rezumatul lunii, stagnare, volum, refacere, discuri, CSV | Node, fără browser |
| `tests/coach-ui.test.js` | tehnicile de antrenament în interfață, la 320 / 360 / 390 px și pe desktop | invitat, fără Firebase |
| `tests/update.test.js` | actualizarea automată: se aplică singură, așteaptă dacă scrii, păstrează antrenamentul; versiunea e crescută față de ce e publicat | invitat, fără Firebase |
| `tests/rules.test.js` | 39 de cazuri pentru `firestore.rules`: izolarea conturilor, validarea datelor, username unic | Firebase Emulator Suite |
| `tests/account.test.js` | cont nou cu username, salutul, sincronizarea, ieșirea din cont, username ocupat, cont fără username, sesiune revocată | Firebase Emulator Suite |

```powershell
node tests/ui.test.js ..\2_Prezentare\screenshots_prezentare\node_modules\playwright
```

Teste anterioare:

- **Interfața și funcțiile:** scripturi Playwright (Microsoft Edge, headless):
  - salvare;
  - offline (service worker);
  - Export / Import;
  - telefon 390 px;
  - funcțiile noi: calendar, recorduri, „Ca data trecută”, țintă, măsurători;
  - modul invitat.
- **Conturi și sincronizare:** pe **Firebase Emulator Suite**, local, fără conturi reale de test:
  - două „dispozitive” cu același cont;
  - un antrenament apare live pe celălalt dispozitiv;
  - o ștergere făcută offline se propagă;
  - alt cont primește `permission-denied`;
  - la ieșire, copia locală se șterge.

---

## Screenshot-uri și prezentare

```powershell
cd ..\2_Prezentare\screenshots_prezentare
npm install
npm run capture
```

`capture.js` pornește un mic server local și deschide aplicația headless (Edge sau Chrome deja instalate). Încarcă datele reale în modul invitat și salvează:

| Fișier | Ce arată |
|---|---|
| `01_tabel_antrenament.png` | tabelul de antrenament |
| `02_rest_timer_dropset.png` | drop-set + cronometrul pornit |
| `03_analiza_progres.png` | tab-ul Progres |
| `04_profil_biometric.png` | tab-ul Corp |
| `05_mobile_responsive.png` | aplicația pe telefon (390×844) |
| `06_istoric_calendar.png` | istoricul cu calendarul |
| `07_logare.png` | ecranul de bun venit |

Prezentarea se regenerează din `screenshots_prezentare/deck/`. Rulezi întâi `npm install`, apoi `node shots.js` și `node build_deck.js`. Generatorul folosește și capturile de prompturi din `screenshots_prezentare/prompturi/`.

---

## Pe ce se bazează calculele

- **Greutatea maximă estimată (1RM):** formula Epley, doar la serii de cel mult 12 repetări. E orientativ.
- **Reperul de 12–20 de serii pe săptămână:** [Baz-Valle și colab., 2022](https://pmc.ncbi.nlm.nih.gov/articles/PMC8884877), pe puține studii cu bărbați tineri antrenați. Se poate schimba din Cont → Obiectiv și ajutor.
- **Seriile indirecte la jumătate:** [Pelland și colab., preprint](https://sportrxiv.org/index.php/server/preprint/view/537).
- **Refacerea musculară:** regulă proprie, simplificată (24 h + 4 h pe serie, maximum 96 h), pornind de la studii în care performanța revine la 48–72 h. Nu e o măsurătoare.
- **Descărcarea:** sugerată după 6 săptămâni la rând; antrenorii o recomandă de obicei la [4–6 săptămâni](https://pmc.ncbi.nlm.nih.gov/articles/PMC10511399/).

---

## De reținut

- **Profilul biometric din datele reale e demonstrativ:** 22 de ani, 180 cm, greutăți între 76 și 78,4 kg. Greutatea țintă și măsurătorile pornesc goale.
- Ca invitat, datele sunt legate de browser. Pe alt dispozitiv folosește un cont sau Export / Import JSON.
- Când pui proiectul în arhiva temei, **nu include folderele `node_modules/`**. Se refac cu `npm install`.
