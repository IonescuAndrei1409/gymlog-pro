/* =====================================================================
 * GymLog Pro — js/data.js
 * ---------------------------------------------------------------------
 * Datele "statice" ale aplicației:
 *   • grupele musculare (13, grupate pe 6 zone) cu culorile din grafice
 *   • catalogul de exerciții (RO + denumirea consacrată în engleză)
 *   • potrivirea automată a grupei pentru exercițiile create de utilizator
 *   • sălile / aparatele (tag-uri)
 *   • cele 4 șabloane de zi (Chest / Leg / Brațe+Umeri+Abd / Back)
 *   • istoricul REAL (9 sesiuni, 22 Sept – 20 Nov 2026), încărcat la cerere
 *     din Setări ("Resetează / Încarcă date reale"); utilizatorii noi pornesc goi
 *   • lista implicită de măsurători corporale
 *   • un profil biometric demonstrativ (de înlocuit cu datele tale)
 *
 * Expune global: window.GymData
 * (scripturi clasice, nu ES modules → aplicația merge direct din file://)
 * ===================================================================== */
(function (global) {
  'use strict';

  /* ---------- Grupe musculare ----------
   * Cheile sunt stabile (salvate în exercițiile create de utilizator).
   * zone = gruparea mare folosită în vederea "Pe zone" a graficului. */
  const GROUPS = {
    piept:      { label: 'Piept',      color: '#f472b6', zone: 'piept' },
    spate:      { label: 'Spate',      color: '#38bdf8', zone: 'spate' },
    umeri:      { label: 'Umeri',      color: '#818cf8', zone: 'umeri' },
    biceps:     { label: 'Biceps',     color: '#c084fc', zone: 'brate' },
    triceps:    { label: 'Triceps',    color: '#e879f9', zone: 'brate' },
    antebrat:   { label: 'Antebraț',   color: '#94a3b8', zone: 'brate' },
    abdomen:    { label: 'Abdomen',    color: '#2dd4bf', zone: 'abdomen' },
    cvadriceps: { label: 'Cvadriceps', color: '#fb923c', zone: 'picioare' },
    femurali:   { label: 'Femurali',   color: '#f59e0b', zone: 'picioare' },
    fesieri:    { label: 'Fesieri',    color: '#f87171', zone: 'picioare' },
    gambe:      { label: 'Gambe',      color: '#facc15', zone: 'picioare' },
    adductori:  { label: 'Adductori',  color: '#a3e635', zone: 'picioare' },
    abductori:  { label: 'Abductori',  color: '#4ade80', zone: 'picioare' },
  };
  const GROUP_ORDER = ['piept', 'spate', 'umeri', 'biceps', 'triceps', 'antebrat', 'abdomen', 'cvadriceps', 'femurali', 'fesieri', 'gambe', 'adductori', 'abductori'];
  const ZONES = {
    piept:    { label: 'Piept',    color: '#f472b6' },
    spate:    { label: 'Spate',    color: '#38bdf8' },
    umeri:    { label: 'Umeri',    color: '#818cf8' },
    brate:    { label: 'Brațe',    color: '#c084fc' },
    abdomen:  { label: 'Abdomen',  color: '#2dd4bf' },
    picioare: { label: 'Picioare', color: '#fb923c' },
  };
  const ZONE_ORDER = ['piept', 'spate', 'umeri', 'brate', 'abdomen', 'picioare'];

  /* ---------- Catalogul de exerciții ----------
   * id         – cheie STABILĂ (folosită în istoric; nu se schimbă la redenumire)
   * name       – numele afișat: română + denumirea uzuală în engleză
   * group      – cheie din GROUPS
   * muscle     – detaliu opțional (ex: "Deltoid lateral"); implicit = grupa
   * bodyweight – cu greutatea corpului (kg = greutate adăugată, gol = la liber)
   * timed      – se măsoară în secunde, nu în repetări (plank)
   * aka        – alte denumiri folosite la căutare (inclusiv numele vechi din aplicație)
   * Primele 28 de id-uri sunt cele din versiunile anterioare — istoricul rămâne legat de ele. */
  const x = (id, name, group, o = {}) => Object.assign({ id, name, group }, o);
  const EXERCISES = [
    // ---------- Piept ----------
    x('bench', 'Împins orizontal cu bara (Bench press)', 'piept', { aka: 'banca piept impins culcat' }),
    x('db_bench', 'Împins orizontal cu gantere (Dumbbell bench press)', 'piept', { aka: 'banca gantere' }),
    x('incline_bench', 'Împins înclinat cu bara (Incline bench press)', 'piept', { muscle: 'Piept superior', aka: 'banca inclinata' }),
    x('chest_incline_db', 'Împins înclinat cu gantere (Incline dumbbell press)', 'piept', { muscle: 'Piept superior', aka: 'chest press inclinat gantere' }),
    x('decline_bench', 'Împins declinat cu bara (Decline bench press)', 'piept', { muscle: 'Piept inferior' }),
    x('chest_press', 'Chest press la aparat (Machine chest press)', 'piept', { aka: 'chest press aparat' }),
    x('incline_machine_press', 'Împins înclinat la aparat (Incline machine press)', 'piept', { muscle: 'Piept superior' }),
    x('smith_incline', 'Împins înclinat la Smith (Smith incline press)', 'piept', { muscle: 'Piept superior' }),
    x('pec_fly', 'Fluturări la aparat (Pec deck / Pec fly)', 'piept', { aka: 'pec fly aparat butterfly fluturari' }),
    x('db_fly', 'Fluturări cu gantere (Dumbbell fly)', 'piept'),
    x('cable_crossover', 'Fluturări la cablu (Cable crossover)', 'piept', { aka: 'crossover scripete' }),
    x('low_cable_fly', 'Fluturări la cablu de jos în sus (Low-to-high cable fly)', 'piept', { muscle: 'Piept superior' }),
    x('dips', 'Flotări la paralele (Dips)', 'piept', { muscle: 'Piept / Triceps', bodyweight: true, aka: 'dips paralele' }),
    x('pushups', 'Flotări (Push-ups)', 'piept', { bodyweight: true }),
    x('db_pullover', 'Pullover cu gantera (Dumbbell pullover)', 'piept', { muscle: 'Piept / Dorsali' }),
    // ---------- Spate ----------
    x('tractiuni', 'Tracțiuni la bară (Pull-ups)', 'spate', { muscle: 'Dorsali', bodyweight: true, aka: 'tractiuni' }),
    x('chinups', 'Tracțiuni cu priză inversă (Chin-ups)', 'spate', { muscle: 'Dorsali / Biceps', bodyweight: true }),
    x('assisted_pullup', 'Tracțiuni asistate la aparat (Assisted pull-up)', 'spate', { muscle: 'Dorsali' }),
    x('pulldown', 'Tracțiuni la scripete (Lat pulldown)', 'spate', { muscle: 'Dorsali', aka: 'scripete pulldown helcometru' }),
    x('close_pulldown', 'Tracțiuni la scripete cu priză îngustă (Close-grip pulldown)', 'spate', { muscle: 'Dorsali', aka: 'helcometru priza ingusta' }),
    x('straight_arm_pulldown', 'Pullover la cablu (Straight-arm pulldown)', 'spate', { muscle: 'Dorsali' }),
    x('pulley', 'Ramat la scripete orizontal (Seated cable row)', 'spate', { muscle: 'Spate (mijloc)', aka: 'pulley scripete ramat jos' }),
    x('ramat_gantera', 'Ramat cu gantera (One-arm dumbbell row)', 'spate', { muscle: 'Dorsali' }),
    x('barbell_row', 'Ramat cu bara (Barbell row)', 'spate', { muscle: 'Spate (mijloc)', aka: 'ramat aplecat' }),
    x('tbar_row', 'Ramat la bara T (T-bar row)', 'spate', { muscle: 'Spate (mijloc)' }),
    x('machine_row', 'Ramat la aparat (Machine row)', 'spate', { muscle: 'Spate (mijloc)' }),
    x('deadlift', 'Îndreptări (Deadlift)', 'spate', { muscle: 'Spate / Lanț posterior', aka: 'indreptari clasice' }),
    x('back_ext', 'Hiperextensii (Back extension)', 'spate', { muscle: 'Lombari', aka: 'lombari extensii spate' }),
    x('traps', 'Ridicări de umeri cu gantere (Dumbbell shrugs)', 'spate', { muscle: 'Trapez', aka: 'traps gantere trapez' }),
    x('barbell_shrug', 'Ridicări de umeri cu bara (Barbell shrugs)', 'spate', { muscle: 'Trapez', aka: 'trapez' }),
    // ---------- Umeri ----------
    x('ohp', 'Presă militară cu bara (Overhead press)', 'umeri', { muscle: 'Deltoid anterior', aka: 'military press presa deasupra capului' }),
    x('umeri_gantere', 'Presă umeri cu gantere (Dumbbell shoulder press)', 'umeri', { aka: 'umeri gantere' }),
    x('umeri_aparat', 'Presă umeri la aparat (Machine shoulder press)', 'umeri', { aka: 'umeri aparat' }),
    x('arnold_press', 'Presă Arnold (Arnold press)', 'umeri'),
    x('side_delts', 'Ridicări laterale cu gantere (Lateral raise)', 'umeri', { muscle: 'Deltoid lateral', aka: 'side delts umeri laterali' }),
    x('cable_lateral', 'Ridicări laterale la cablu (Cable lateral raise)', 'umeri', { muscle: 'Deltoid lateral' }),
    x('machine_lateral', 'Ridicări laterale la aparat (Machine lateral raise)', 'umeri', { muscle: 'Deltoid lateral' }),
    x('front_raise', 'Ridicări frontale (Front raise)', 'umeri', { muscle: 'Deltoid anterior' }),
    x('rear_delt_fly', 'Fluturări inverse cu gantere (Rear delt fly)', 'umeri', { muscle: 'Deltoid posterior', aka: 'rear delts' }),
    x('reverse_pec_deck', 'Fluturări inverse la aparat (Reverse pec deck)', 'umeri', { muscle: 'Deltoid posterior', aka: 'rear delts aparat' }),
    x('face_pull', 'Face pull la cablu (Face pull)', 'umeri', { muscle: 'Deltoid posterior' }),
    x('upright_row', 'Ramat vertical (Upright row)', 'umeri', { muscle: 'Deltoid lateral / Trapez' }),
    // ---------- Biceps ----------
    x('biceps_gantere', 'Flexii biceps cu gantere (Dumbbell curl)', 'biceps', { aka: 'biceps gantere' }),
    x('barbell_curl', 'Flexii biceps cu bara (Barbell curl)', 'biceps'),
    x('ez_curl', 'Flexii biceps cu bara EZ (EZ-bar curl)', 'biceps'),
    x('hammer_curl', 'Flexii ciocan (Hammer curl)', 'biceps', { muscle: 'Biceps / Brahial' }),
    x('preacher_curl', 'Flexii la banca Scott (Preacher curl)', 'biceps', { aka: 'scott' }),
    x('incline_curl', 'Flexii pe banca înclinată (Incline dumbbell curl)', 'biceps'),
    x('concentration_curl', 'Flexii concentrate (Concentration curl)', 'biceps'),
    x('biceps_cablu', 'Flexii biceps la cablu (Cable curl)', 'biceps', { aka: 'biceps cablu scripete' }),
    x('machine_curl', 'Flexii biceps la aparat (Machine curl)', 'biceps'),
    // ---------- Triceps ----------
    x('triceps_vbar', 'Extensii triceps la cablu cu bară V (V-bar pushdown)', 'triceps', { aka: 'triceps v-bar scripete' }),
    x('rope_pushdown', 'Extensii triceps la cablu cu frânghie (Rope pushdown)', 'triceps', { aka: 'franghie scripete' }),
    x('straight_pushdown', 'Extensii triceps la cablu cu bară dreaptă (Straight-bar pushdown)', 'triceps'),
    x('triceps_overhead', 'Extensii triceps peste cap cu gantera (Overhead dumbbell extension)', 'triceps', { aka: 'overhead triceps gantera' }),
    x('cable_overhead_ext', 'Extensii triceps peste cap la cablu (Overhead cable extension)', 'triceps'),
    x('skullcrusher', 'Extensii culcat cu bara EZ (Skull crushers)', 'triceps', { aka: 'french press' }),
    x('close_grip_bench', 'Împins cu priză îngustă (Close-grip bench press)', 'triceps'),
    x('bench_dips', 'Flotări la bancă (Bench dips)', 'triceps', { bodyweight: true }),
    x('kickback', 'Kickback triceps cu gantera (Triceps kickback)', 'triceps'),
    x('triceps_dip_machine', 'Dips la aparat (Triceps dip machine)', 'triceps'),
    // ---------- Antebraț ----------
    x('antebrat', 'Flexii de încheietură (Wrist curl)', 'antebrat', { aka: 'antebrat' }),
    x('reverse_wrist_curl', 'Extensii de încheietură (Reverse wrist curl)', 'antebrat'),
    x('reverse_curl', 'Flexii cu priză inversă (Reverse curl)', 'antebrat', { muscle: 'Antebraț / Brahioradial' }),
    x('farmer_walk', 'Mersul fermierului (Farmer’s walk)', 'antebrat', { muscle: 'Antebraț / Priză', aka: 'farmer carry' }),
    // ---------- Abdomen ----------
    x('abd_sup', 'Crunch la aparat — abdomen superior (Ab crunch machine)', 'abdomen', { aka: 'abdomen superior aparat' }),
    x('abd_inf', 'Abdomen inferior la aparat (Lower ab machine)', 'abdomen', { aka: 'abdomen inferior' }),
    x('crunch', 'Abdomene pe saltea (Crunches)', 'abdomen', { bodyweight: true, aka: 'abdomene crunch' }),
    x('reverse_crunch', 'Crunch invers (Reverse crunch)', 'abdomen', { bodyweight: true }),
    x('cable_crunch', 'Crunch la cablu (Cable crunch)', 'abdomen', { aka: 'abdomen scripete' }),
    x('hanging_leg_raise', 'Ridicări de picioare la bară (Hanging leg raise)', 'abdomen', { bodyweight: true }),
    x('knee_raise', 'Ridicări de genunchi la paralele (Captain’s chair knee raise)', 'abdomen', { bodyweight: true }),
    x('lying_leg_raise', 'Ridicări de picioare culcat (Lying leg raise)', 'abdomen', { bodyweight: true }),
    x('plank', 'Plank (Plank)', 'abdomen', { bodyweight: true, timed: true, aka: 'planșă planse secunde' }),
    x('side_plank', 'Plank lateral (Side plank)', 'abdomen', { muscle: 'Oblici', bodyweight: true, timed: true }),
    x('russian_twist', 'Rotații rusești (Russian twist)', 'abdomen', { muscle: 'Oblici' }),
    x('bicycle_crunch', 'Abdomene bicicletă (Bicycle crunch)', 'abdomen', { muscle: 'Oblici', bodyweight: true }),
    x('ab_wheel', 'Roata pentru abdomen (Ab wheel rollout)', 'abdomen', { bodyweight: true }),
    x('woodchopper', 'Rotații la cablu pentru oblici (Cable woodchopper)', 'abdomen', { muscle: 'Oblici' }),
    // ---------- Cvadriceps ----------
    x('genuflexiuni', 'Genuflexiuni cu bara (Back squat)', 'cvadriceps', { aka: 'squat kniebeuge' }),
    x('front_squat', 'Genuflexiuni frontale (Front squat)', 'cvadriceps'),
    x('smith_squat', 'Genuflexiuni la Smith (Smith machine squat)', 'cvadriceps'),
    x('hack_squat', 'Hack squat la aparat (Hack squat)', 'cvadriceps'),
    x('goblet_squat', 'Genuflexiuni goblet (Goblet squat)', 'cvadriceps'),
    x('presa', 'Presă picioare (Leg press)', 'cvadriceps', { aka: 'presa 45' }),
    x('leg_ext', 'Extensii cvadriceps la aparat (Leg extension)', 'cvadriceps', { aka: 'leg extension extensii picioare' }),
    x('lunges', 'Fandări cu gantere (Dumbbell lunges)', 'cvadriceps'),
    x('bulgarian', 'Genuflexiuni bulgărești (Bulgarian split squat)', 'cvadriceps', { aka: 'fandari bulgaresti' }),
    x('step_up', 'Urcări pe bancă (Step-ups)', 'cvadriceps'),
    x('pendulum_squat', 'Pendulum squat la aparat (Pendulum squat)', 'cvadriceps'),
    // ---------- Femurali ----------
    x('hams', 'Flexii femurale la aparat (Leg curl)', 'femurali', { aka: 'hams leg curl' }),
    x('lying_leg_curl', 'Flexii femurale culcat (Lying leg curl)', 'femurali'),
    x('seated_leg_curl', 'Flexii femurale șezând (Seated leg curl)', 'femurali'),
    x('standing_leg_curl', 'Flexii femurale din picioare (Standing leg curl)', 'femurali'),
    x('rdl', 'Îndreptări românești (Romanian deadlift)', 'femurali', { aka: 'rdl' }),
    x('stiff_leg_dl', 'Îndreptări cu picioarele întinse (Stiff-leg deadlift)', 'femurali'),
    x('good_morning', 'Good morning cu bara (Good morning)', 'femurali'),
    x('nordic_curl', 'Flexii nordice (Nordic hamstring curl)', 'femurali', { bodyweight: true }),
    // ---------- Fesieri ----------
    x('hip_thrust', 'Hip thrust cu bara (Barbell hip thrust)', 'fesieri'),
    x('hip_thrust_machine', 'Hip thrust la aparat (Hip thrust machine)', 'fesieri'),
    x('glute_bridge', 'Pod pentru fesieri (Glute bridge)', 'fesieri'),
    x('cable_kickback', 'Extensii de șold la cablu (Cable glute kickback)', 'fesieri', { aka: 'kickback fesieri' }),
    x('glute_kickback_machine', 'Aparat pentru fesieri (Glute kickback machine)', 'fesieri'),
    x('sumo_deadlift', 'Îndreptări sumo (Sumo deadlift)', 'fesieri', { muscle: 'Fesieri / Adductori' }),
    x('reverse_lunge', 'Fandări înapoi (Reverse lunges)', 'fesieri', { muscle: 'Fesieri / Cvadriceps' }),
    // ---------- Gambe ----------
    x('gambe', 'Ridicări pe vârfuri la aparat (Calf raise machine)', 'gambe', { aka: 'gambe calf' }),
    x('standing_calf', 'Ridicări pe vârfuri din picioare (Standing calf raise)', 'gambe'),
    x('seated_calf', 'Ridicări pe vârfuri șezând (Seated calf raise)', 'gambe', { muscle: 'Solear' }),
    x('leg_press_calf', 'Ridicări pe vârfuri la presă (Leg press calf raise)', 'gambe'),
    x('smith_calf', 'Ridicări pe vârfuri la Smith (Smith calf raise)', 'gambe'),
    x('single_calf_db', 'Ridicări pe vârfuri pe un picior cu gantera (Single-leg calf raise)', 'gambe'),
    // ---------- Adductori ----------
    x('adductor', 'Aparat adductori (Hip adduction machine)', 'adductori', { aka: 'adductor interior coapsa' }),
    x('cable_adduction', 'Adducții la cablu (Cable hip adduction)', 'adductori'),
    x('sumo_goblet', 'Genuflexiuni sumo cu gantera (Sumo goblet squat)', 'adductori', { muscle: 'Adductori / Fesieri' }),
    x('copenhagen', 'Plank Copenhaga (Copenhagen plank)', 'adductori', { bodyweight: true, timed: true }),
    // ---------- Abductori ----------
    x('abductor', 'Aparat abductori (Hip abduction machine)', 'abductori', { muscle: 'Abductori / Fesier mijlociu', aka: 'abductor exterior coapsa' }),
    x('cable_abduction', 'Abducții la cablu (Cable hip abduction)', 'abductori'),
    x('band_walk', 'Mers lateral cu bandă elastică (Lateral band walk)', 'abductori', { bodyweight: true }),
    x('side_leg_raise', 'Ridicări laterale de picior culcat (Side-lying leg raise)', 'abductori', { bodyweight: true }),
  ];

  /* ---------- Mușchi secundari ----------
   * Grupele care ajută la un exercițiu compus. La volumul săptămânal, o serie contează
   * 1 pentru grupa principală și 0,5 pentru fiecare grupă secundară (metoda „fracționată”). */
  const SECONDARY = {
    bench: ['triceps', 'umeri'], db_bench: ['triceps', 'umeri'], incline_bench: ['triceps', 'umeri'], chest_incline_db: ['triceps', 'umeri'],
    decline_bench: ['triceps', 'umeri'], chest_press: ['triceps', 'umeri'], incline_machine_press: ['triceps', 'umeri'], smith_incline: ['triceps', 'umeri'],
    dips: ['triceps', 'umeri'], pushups: ['triceps', 'umeri'], db_pullover: ['spate'],
    tractiuni: ['biceps'], chinups: ['biceps'], assisted_pullup: ['biceps'], pulldown: ['biceps'], close_pulldown: ['biceps'],
    pulley: ['biceps'], ramat_gantera: ['biceps'], barbell_row: ['biceps'], tbar_row: ['biceps'], machine_row: ['biceps'],
    deadlift: ['fesieri', 'femurali'], back_ext: ['fesieri', 'femurali'],
    ohp: ['triceps'], umeri_gantere: ['triceps'], umeri_aparat: ['triceps'], arnold_press: ['triceps'], face_pull: ['spate'], upright_row: ['spate'],
    hammer_curl: ['antebrat'], reverse_curl: ['biceps'], farmer_walk: ['spate'],
    close_grip_bench: ['piept', 'umeri'], bench_dips: ['piept'], triceps_dip_machine: ['piept'],
    genuflexiuni: ['fesieri', 'adductori'], front_squat: ['fesieri'], smith_squat: ['fesieri'], hack_squat: ['fesieri'], goblet_squat: ['fesieri'],
    pendulum_squat: ['fesieri'], presa: ['fesieri'], lunges: ['fesieri'], bulgarian: ['fesieri'], step_up: ['fesieri'],
    rdl: ['fesieri', 'spate'], stiff_leg_dl: ['fesieri', 'spate'], good_morning: ['fesieri', 'spate'],
    hip_thrust: ['femurali'], hip_thrust_machine: ['femurali'], glute_bridge: ['femurali'],
    sumo_deadlift: ['femurali', 'cvadriceps', 'spate'], reverse_lunge: ['cvadriceps'], sumo_goblet: ['cvadriceps', 'fesieri'],
  };

  /* ---------- Echipamentul ----------
   * bara / gantere / aparat / cablu / corp — decide pasul de greutate propus și dacă are sens
   * calculatorul de discuri. Se deduce din nume; excepțiile sunt în tabel. */
  const EQUIP = {
    bench: 'bara', incline_bench: 'bara', decline_bench: 'bara', smith_incline: 'bara', barbell_row: 'bara', tbar_row: 'bara', deadlift: 'bara',
    barbell_shrug: 'bara', ohp: 'bara', upright_row: 'bara', barbell_curl: 'bara', ez_curl: 'bara', preacher_curl: 'bara', skullcrusher: 'bara',
    close_grip_bench: 'bara', genuflexiuni: 'bara', front_squat: 'bara', smith_squat: 'bara', smith_calf: 'bara', rdl: 'bara', stiff_leg_dl: 'bara',
    good_morning: 'bara', hip_thrust: 'bara', sumo_deadlift: 'bara',
    arnold_press: 'gantere', front_raise: 'gantere', hammer_curl: 'gantere', incline_curl: 'gantere', concentration_curl: 'gantere', antebrat: 'gantere',
    reverse_wrist_curl: 'gantere', reverse_curl: 'gantere', farmer_walk: 'gantere', russian_twist: 'gantere', goblet_squat: 'gantere', bulgarian: 'gantere',
    step_up: 'gantere', glute_bridge: 'gantere', reverse_lunge: 'gantere', standing_calf: 'gantere', face_pull: 'cablu',
    pulldown: 'cablu', close_pulldown: 'cablu', assisted_pullup: 'aparat', presa: 'aparat',
  };
  function equipOf(e) {
    if (!e) return 'aparat';
    if (EQUIP[e.id]) return EQUIP[e.id];
    if (e.bodyweight) return 'corp';
    const t = fold(e.name);
    if (/(gant|dumbbell|kettle)/.test(t)) return 'gantere';
    if (/(cablu|scripete|cable|pulldown|pushdown|helcometru)/.test(t)) return 'cablu';
    if (/(\bbara\b|barbell|\bez\b|smith|halter)/.test(t)) return 'bara';
    return 'aparat';
  }

  /* ---------- Grupa pentru exercițiile create de utilizator ----------
   * Datele vechi foloseau 5 grupe mari (legs / chest / back / arms / core).
   * La migrare: chest → piept, back → spate, core → abdomen; pentru legs / arms
   * (și pentru orice exercițiu cu grupă lipsă) ghicim din nume, apoi alegem o grupă implicită. */
  const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const NAME_RULES = [
    // reguli specifice înaintea celor generale (ex: „ridicări de umeri” = trapez, nu umeri)
    ['spate', /(shrug|ridicari de umeri|trapez)/],
    ['umeri', /(reverse pec|fluturari inverse|rear delt|upright row|ramat vertical|face pull)/],
    ['triceps', /(close.?grip bench|impins cu priza ingusta|bench dips|flotari la banca)/],
    ['antebrat', /(reverse curl|flexii cu priza inversa)/],
    ['fesieri', /(sumo deadlift|indreptari sumo)/],
    ['abductori', /(abduct|exterior coaps|band walk|mers lateral|laterale de picior)/],
    ['adductori', /(adduct|aductor|interior coaps|copenhag)/],
    ['abdomen', /(abdom|\babs?\b|crunch|plank|plansa|oblic|russian|leg raise|knee raise|ridicari de (picioare|genunchi)|ab wheel|sit.?up|\babd\b)/],
    ['gambe', /(gamb|calf|calves|varfuri|solear)/],
    ['fesieri', /(fesier|glute|hip thrust|\bfund|pod pentru)/],
    ['femurali', /(femural|hamstring|leg curl|\bhams\b|romanian|\brdl\b|good morning|nordic|picioarele intinse)/],
    ['antebrat', /(antebrat|wrist|incheietur|forearm|farmer|fermier)/],
    ['triceps', /(triceps|pushdown|skull|kickback|french press)/],
    ['biceps', /(biceps|\bcurl\b|ciocan|hammer|scott|preacher)/],
    ['umeri', /(umer|shoulder|delt|lateral raise|ridicari laterale|militar|arnold|face pull|overhead press|ridicari frontale)/],
    ['cvadriceps', /(cvadriceps|quad|squat|genuflex|presa picioare|leg press|leg ext|fandar|lunge|step.?up)/],
    ['spate', /(spate|\bback\b|\blats?\b|pulldown|pull.?up|chin.?up|tractiun|ramat|\brow\b|deadlift|indreptar|shrug|trapez|traps|hiperext|lombar)/],
    ['piept', /(piept|chest|bench|impins|\bpec|fly|flutur|flotar|push.?up|crossover|\bdips\b)/],
  ];
  function inferGroup(name) {
    const t = fold(name);
    const hit = NAME_RULES.find(([, re]) => re.test(t));
    return hit ? hit[0] : null;
  }
  const LEGACY = { chest: 'piept', back: 'spate', core: 'abdomen', legs: 'cvadriceps', arms: 'biceps' };
  /* Grupa validă pentru un exercițiu creat de utilizator (sau null dacă nu se poate deduce). */
  function resolveGroup(group, name) {
    if (GROUPS[group]) return group;
    const guess = inferGroup(name);
    if (guess) return guess;
    return LEGACY[group] || null;
  }

  /* ---------- Săli / aparate ----------
   * Tag-ul contează la scripeți și aparate: 50 kg la "Salsa" ≠ 50 kg la "Columbia".
   * Comparațiile și recordurile se fac doar între sesiuni din aceeași sală. */
  const GYMS = ['General', 'Columbia', 'Salsa'];

  /* Discurile uzuale într-o sală (kg, bucata) și barele. */
  const PLATES = [25, 20, 15, 10, 5, 2.5, 1.25];
  const BARS = [{ kg: 20, label: 'Olimpică 20 kg' }, { kg: 15, label: '15 kg' }, { kg: 10, label: 'EZ 10 kg' }, { kg: 0, label: 'Fără bară' }];

  /* ---------- Tag-uri rapide pentru notițe ---------- */
  const NOTE_TAGS = ['Controlat / Lent', 'Cu ajutor', 'Greu', 'Obosit'];

  /* ---------- Șabloane de zi ----------
   * items[].gym = null → "automat": se folosește sala de data trecută. */
  const item = (exId, gym = null) => ({ exId, gym });
  const DEFAULT_TEMPLATES = [
    {
      id: 'chest', name: 'Chest Day', subtitle: 'Piept + Triceps + Gambe', color: '#f472b6',
      items: ['dips', 'chest_incline_db', 'chest_press', 'pec_fly', 'triceps_vbar', 'triceps_overhead', 'gambe'].map((id) => item(id)),
    },
    {
      id: 'legs', name: 'Leg Day', subtitle: 'Picioare', color: '#fb923c',
      items: ['presa', 'gambe', 'hams', 'leg_ext', 'adductor', 'abductor'].map((id) => item(id)),
    },
    {
      id: 'arms', name: 'Brațe + Umeri + Abd', subtitle: 'Brațe + Umeri + Abdomen', color: '#c084fc',
      items: ['abd_sup', 'umeri_gantere', 'biceps_gantere', 'abd_inf', 'umeri_aparat', 'biceps_cablu'].map((id) => item(id)),
    },
    {
      id: 'back', name: 'Back Day', subtitle: 'Spate + Traps + Delts + Antebraț', color: '#38bdf8',
      items: ['tractiuni', 'pulley', 'pulldown', 'traps', 'side_delts', 'antebrat'].map((id) => item(id)),
    },
  ];

  /* =====================================================================
   * ISTORIC REAL PREÎNCĂRCAT
   * Notație compactă:
   *   ex(id, [kgÎnc, repsÎnc] | null, [[kg, reps, [[dropKg, dropReps]]], ...], opțiuni)
   * ===================================================================== */
  function ex(exId, warm, sets, opts = {}) {
    return {
      exId,
      gym: opts.gym || 'General',
      tags: opts.tags || [],
      note: opts.note || '',
      warmup: warm ? { kg: warm[0], reps: warm[1], bw: warm[0] === 0, done: true } : null,
      sets: sets.map(([kg, reps, drops]) => ({
        kg, reps, done: true,
        drops: (drops || []).map(([dk, dr]) => ({ kg: dk, reps: dr })),
      })),
    };
  }

  function session(date, templateId, title, exercises, opts = {}) {
    const id = 'w-' + date;
    const ts = new Date(date + 'T18:00:00').getTime();
    return {
      id, date, templateId, title,
      tags: opts.tags || [], note: opts.note || '',
      exercises: exercises.map((e, i) => Object.assign({ uid: id + '-' + i }, e)),
      createdAt: ts, updatedAt: ts,
    };
  }

  const REAL_HISTORY = [
    session('2026-09-22', 'arms', 'Brațe + Umeri + Abd', [
      ex('abd_sup',        [15, 20], [[35, 14], [45, 12], [58, 2, [[50, 4]]]]),
      ex('umeri_gantere',  [5, 20],  [[18, 14], [20, 12]]),
      ex('biceps_gantere', [10, 12], [[17.5, 9], [17.5, 7], [15, 10]]),
      ex('abd_inf',        [20, 20], [[41, 14], [57, 12], [65, 6]]),
      ex('umeri_aparat',   null,     [[80, 10], [96, 3]]),
      ex('biceps_cablu',   null,     [[30, 12], [40, 9]]),
    ]),
    session('2026-09-24', 'legs', 'Leg Day', [
      ex('presa',   [50, 14], [[100, 14], [140, 12], [165, 6]]),
      ex('gambe',   null,     [[75, 12], [100, 10], [120, 8], [120, 8]]),
      ex('hams',    [24, 12], [[48, 12], [64, 6]]),
      ex('leg_ext', [25, 14], [[50, 11], [70, 5, [[50, 5]]]]),
    ]),
    session('2026-09-28', 'chest', 'Chest Day', [
      ex('dips',             [0, 12], [[10, 8], [10, 7], [10, 4]]),
      ex('chest_incline_db', null,    [[26, 8], [26, 7], [24, 11]]),
      ex('chest_press',      null,    [[45, 12], [55, 10], [65, 4, [[60, 3]]]]),
      ex('triceps_vbar',     null,    [[35, 8], [35, 4], [25, 11]]),
    ]),
    session('2026-10-02', 'legs', 'Leg Day', [
      ex('presa',   [50, 12], [[100, 12], [130, 10], [170, 8]]),
      ex('gambe',   [20, 12], [[80, 12], [100, 9], [120, 6]]),
      ex('hams',    [24, 12], [[48, 12], [64, 6]]),
      ex('leg_ext', [25, 14], [[50, 12], [70, 7, [[50, 3]]]]),
    ]),
    session('2026-10-11', 'back', 'Back Day', [
      ex('tractiuni',  null,     [[10, 6], [10, 3], [0, 7]]),
      ex('pulley',     [20, 12], [[35, 12], [50, 11], [50, 11]]),
      ex('traps',      null,     [[22.5, 12], [25, 10], [27.5, 8]]),
      ex('side_delts', null,     [[7.5, 12], [10, 13], [10, 11]]),
    ]),
    session('2026-11-03', 'chest', 'Chest Day', [
      ex('chest_incline_db', null,     [[26, 12], [26, 10], [26, 8]]),
      ex('gambe',            [30, 12], [[100, 11], [120, 7], [120, 8]]),
      ex('triceps_overhead', null,     [[10, 7], [7, 12], [12, 12]]),
      ex('triceps_vbar',     null,     [[35, 8], [30, 10], [25, 12]]),
      ex('pec_fly',          [30, 12], [[50, 12], [50, 7], [40, 7]]),
    ]),
    session('2026-11-16', 'arms', 'Brațe + Umeri + Abd', [
      ex('abd_sup',        [30, 12], [[45, 12], [58, 8]]),
      ex('umeri_gantere',  [12, 14], [[20, 12], [24, 4], [22.5, 7]]),
      ex('biceps_gantere', null,     [[17.5, 8], [17.5, 7], [17.5, 8]]),
      ex('umeri_aparat',   null,     [[99, 12], [110, 12]], { gym: 'Columbia' }),
      ex('biceps_cablu',   null,     [[35, 10], [50, 5], [50, 5]]),
    ]),
    session('2026-11-18', 'back', 'Back Day', [
      ex('tractiuni',  [0, 5],   [], { tags: ['Controlat / Lent'] }),
      ex('pulley',     [25, 12], [[50, 12], [65, 12]], { gym: 'Salsa' }),
      ex('pulldown',   null,     [[57, 12], [73, 6]]),
      ex('traps',      [12, 12], [[25, 12], [27.5, 11]]),
      ex('side_delts', [5, 12],  [[7.5, 12], [12.5, 7, [[10, 7]]]]),
      ex('antebrat',   null,     [[7.5, 18], [12.5, 12], [15, 9]]),
    ]),
    session('2026-11-20', 'legs', 'Leg Day', [
      ex('presa',    [50, 12], [[120, 12], [135, 11], [170, 9]]),
      ex('gambe',    [30, 12], [[100, 12], [110, 9], [120, 6]]),
      ex('hams',     [32, 12], [[56, 11], [64, 10]]),
      ex('adductor', [25, 12], [[40, 12], [60, 12]]),
      ex('abductor', [20, 12], [[40, 12], [50, 10]]),
    ]),
  ];

  /* ---------- Profil biometric DEMONSTRATIV ----------
   * Valori de exemplu, ca tab-ul "Corp" să nu fie gol la prima rulare.
   * Se modifică direct din aplicație (tab-ul Corp). */
  const DEMO_PROFILE = { sex: 'M', age: 22, height: 180, goal: 'hipertrofie', activity: 1.55 };
  const DEMO_WEIGHT_LOG = [
    ['2026-09-20', 76.0], ['2026-09-27', 76.4], ['2026-10-04', 76.8], ['2026-10-11', 76.6],
    ['2026-10-18', 77.1], ['2026-10-25', 77.5], ['2026-11-01', 77.4], ['2026-11-08', 77.9],
    ['2026-11-15', 78.2], ['2026-11-21', 78.4],
  ].map(([date, kg]) => ({ date, kg }));

  /* ---------- Măsurători corporale (lista e editabilă din aplicație) ---------- */
  const DEFAULT_MEASURES = [
    { id: 'talie', label: 'Talie' },
    { id: 'piept', label: 'Piept' },
    { id: 'brat', label: 'Braț (încordat)' },
    { id: 'coapsa', label: 'Coapsă' },
  ];

  const clone = (o) => JSON.parse(JSON.stringify(o));

  /* Setările. restAuto apare doar când e oprit (false): pauza nu mai pornește singură după o serie.
   * exPrefs = preferințe pe exercițiu: { exId: { min, max, step, pin, goalKg, goalReps } }
   * (interval de repetări, pas de greutate, notă fixă, obiectiv). Stau în „settings”, deci se
   * sincronizează cu regulile Firestore deja publicate. */
  function defaultSettings() {
    return {
      restSeconds: 90, sound: true, fabMin: false,
      rir: true, target: true, wakeLock: true,
      weekGoal: 3, volMin: 12, volMax: 20,
      bar: 20, plates: PLATES.slice(), deloadUntil: null, exPrefs: {},
    };
  }

  /* Starea completă a aplicației (aceeași formă e salvată în localStorage).
   * Un utilizator nou (invitat sau cont) pornește de aici: fără antrenamente,
   * doar cu cele 4 șabloane de zi. */
  function createEmptyState() {
    return {
      schema: 3,
      workouts: [],
      templates: clone(DEFAULT_TEMPLATES),
      customExercises: [],
      gyms: ['General'],         // „General” = fără sală notată; restul le adaugă utilizatorul
      profile: { sex: 'M', age: null, height: null, goal: 'hipertrofie', activity: 1.55, targetWeight: null },
      weightLog: [],
      measureTypes: clone(DEFAULT_MEASURES),
      measureLog: [],
      exerciseRest: {},          // pauza ținută minte pe exercițiu: { exId: secunde }
      settings: defaultSettings(),
      ui: { tab: 'log', progressEx: null, progressGym: 'all', progressMetric: 'kg', donutRange: 30, donutView: 'groups', muscleView: 'recovery', compareId: null, historyFilter: 'all' },
      draft: null,
    };
  }

  /* "Resetează / Încarcă date reale": cele 9 sesiuni reale + profilul demo. */
  function createDemoState() {
    const s = createEmptyState();
    s.workouts = clone(REAL_HISTORY);
    s.gyms = GYMS.slice();
    Object.assign(s.profile, clone(DEMO_PROFILE));
    s.weightLog = clone(DEMO_WEIGHT_LOG);
    return s;
  }

  global.GymData = Object.freeze({
    GROUPS, GROUP_ORDER, ZONES, ZONE_ORDER, EXERCISES, GYMS, NOTE_TAGS,
    inferGroup, resolveGroup, fold, SECONDARY, equipOf, PLATES, BARS, defaultSettings,
    REST_PRESETS: [60, 90, 120],
    TEMPLATE_COLORS: ['#f472b6', '#fb923c', '#c084fc', '#38bdf8', '#34d399', '#facc15', '#f87171', '#7b8cff'],
    REAL_HISTORY_COUNT: REAL_HISTORY.length,
    REST_OPTIONS: [60, 90, 120, 180],
    defaultTemplates: () => clone(DEFAULT_TEMPLATES),
    defaultMeasures: () => clone(DEFAULT_MEASURES),
    createEmptyState,
    createDemoState,
  });
})(window);
