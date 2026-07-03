/* data.js — Programme d'entraînement (statique, lu par logic.js / app.js)
 *
 * Chaque séance contient des SLOTS. Un slot = un pattern de mouvement avec
 * 1 à 3 VARIANTES qui tournent automatiquement tous les 2 mois (bloc) :
 * variante active = variants[bloc % variants.length].
 * Un slot à variante unique est fixe (coiffe, face pull, mobilité — santé épaule
 * et routines : la constance y prime).
 *
 * Chaque variante (exercice) :
 *   id       identifiant stable (clé d'historique en localStorage — ne jamais changer)
 *   name     libellé affiché
 *   target   libellé "séries × reps"
 *   type     'charge' | 'reps' | 'hold' | 'mob'
 *   cat      'explosif' | 'compose' | 'isolation' | 'coiffe' | undefined
 *   inc      incrément de charge en kg (type 'charge' uniquement)
 *   low      cible basse : reps (charge/reps) ou secondes (hold)
 *   perSide  true si l'exercice se fait par côté / par jambe
 *   note     rappel spécifique éventuel
 */
const PROGRAM = [
  {
    id: 'bas-a',
    name: 'Bas A',
    subtitle: 'Explosivité',
    exercises: [
      { variants: [
        { id: 'goblet-squat',   name: 'Goblet squat',          target: '4 × 8', type: 'charge', cat: 'explosif', inc: 2.5, low: 8,
          note: 'Hauteur/netteté du geste avant tout : si ça ralentit, tu restes au poids.' },
        { id: 'front-squat-h',  name: 'Squat avant haltères',  target: '4 × 6', type: 'charge', cat: 'explosif', inc: 2.5, low: 6,
          note: 'Montée explosive, descente contrôlée.' },
        { id: 'squat-saute',    name: 'Squat sauté lesté léger', target: '4 × 6', type: 'reps', cat: 'explosif', low: 6,
          note: 'Charge légère et fixe (10-20 % du poids de corps) : la hauteur de saut est le juge.' },
      ]},
      { variants: [
        { id: 'box-jump',       name: 'Box jump',              target: '4 × 5', type: 'reps', cat: 'explosif', low: 5,
          note: 'Netteté avant le nombre : quand les reps sont propres, monte la hauteur de box plutôt que le nombre.' },
        { id: 'depth-jump',     name: 'Saut en profondeur',    target: '3 × 5', type: 'reps', cat: 'explosif', low: 5,
          note: 'Boîte basse pour commencer, contact au sol le plus bref possible.' },
        { id: 'broad-jump',     name: 'Saut en longueur',      target: '4 × 5', type: 'reps', cat: 'explosif', low: 5,
          note: 'Réception amortie et stable avant de chercher la distance.' },
      ]},
      { variants: [
        { id: 'fente-bulgare',  name: 'Fente bulgare',         target: '3 × 8 / jambe',  type: 'charge', cat: 'compose', inc: 2.5, low: 8,  perSide: true },
        { id: 'fente-arriere',  name: 'Fente arrière déficit', target: '3 × 8 / jambe',  type: 'charge', cat: 'compose', inc: 2.5, low: 8,  perSide: true },
        { id: 'fente-marchee',  name: 'Fente avant marchée',   target: '3 × 10 / jambe', type: 'charge', cat: 'compose', inc: 2.5, low: 10, perSide: true },
      ]},
      { variants: [
        { id: 'rdl-uni',        name: 'RDL unijambiste',           target: '3 × 8 / jambe',  type: 'charge', cat: 'compose', inc: 2.5, low: 8, perSide: true },
        { id: 'sdt-tendues',    name: 'SDT jambes tendues haltères', target: '3 × 10',       type: 'charge', cat: 'compose', inc: 2.5, low: 10 },
        { id: 'hip-thrust-uni', name: 'Hip thrust unilatéral',     target: '3 × 10 / jambe', type: 'charge', cat: 'compose', inc: 2.5, low: 10, perSide: true },
      ]},
      { variants: [
        { id: 'mollets-1j',     name: 'Mollets debout 1 jambe',    target: '3 × 15 / jambe', type: 'charge', cat: 'compose', inc: 2.5, low: 15, perSide: true },
        { id: 'pogo-hops',      name: 'Pogo hops',                 target: '3 × 20',         type: 'reps', cat: 'explosif', low: 20,
          note: 'Cheville élastique : rebonds courts, talons qui ne s\'écrasent pas.' },
        { id: 'mollets-exc-l',  name: 'Mollets excentriques lestés', target: '3 × 12',       type: 'charge', cat: 'compose', inc: 2.5, low: 12,
          note: 'Descente en 3-4 s : tendon d\'Achille et cheville (appuis basket).' },
      ]},
    ],
  },
  {
    id: 'bas-b',
    name: 'Bas B',
    subtitle: 'Proprioception',
    exercises: [
      { variants: [
        { id: 'squat-uni',      name: 'Squat unijambiste assisté', target: '3 × 6 / jambe', type: 'charge', cat: 'compose', inc: 2.5, low: 6, perSide: true },
        { id: 'pistol-box',     name: 'Pistol au caisson',         target: '3 × 6 / jambe', type: 'charge', cat: 'compose', inc: 2.5, low: 6, perSide: true,
          note: 'Descente contrôlée jusqu\'au caisson, remonte sans élan.' },
        { id: 'skater-squat',   name: 'Skater squat',              target: '3 × 8 / jambe', type: 'charge', cat: 'compose', inc: 2.5, low: 8, perSide: true },
      ]},
      { variants: [
        { id: 'presse-uni',     name: 'Presse à cuisses unilatérale', target: '3 × 10 / jambe', type: 'charge', cat: 'compose', inc: 5,   low: 10, perSide: true },
        { id: 'step-up',        name: 'Step-up haltères',            target: '3 × 10 / jambe', type: 'charge', cat: 'compose', inc: 2.5, low: 10, perSide: true,
          note: 'Pousse dans le talon de la jambe haute, sans élan du pied bas.' },
        { id: 'presse-tempo',   name: 'Presse à cuisses tempo 3-1-1', target: '3 × 12',        type: 'charge', cat: 'compose', inc: 5,   low: 12 },
      ]},
      { variants: [
        { id: 'sauts-lat',      name: 'Sauts latéraux',            target: '4 × 10 A/R', type: 'reps', low: 10 },
        { id: 'skater-bounds',  name: 'Bonds latéraux une jambe',  target: '4 × 8',      type: 'reps', low: 8,
          note: 'Stabilise chaque réception 1 s avant de repartir (cheville).' },
        { id: 'sauts-croix',    name: 'Sauts en croix',            target: '4 × 10',     type: 'reps', low: 10,
          note: 'Avant / arrière / latéral : appuis courts et précis.' },
      ]},
      { variants: [
        { id: 'pallof',         name: 'Pallof press',              target: '3 × 30 s / côté', type: 'hold', low: 30, perSide: true },
        { id: 'anti-rotation',  name: 'Anti-rotation à genoux',    target: '3 × 30 s / côté', type: 'hold', low: 30, perSide: true },
      ]},
    ],
  },
  {
    id: 'haut-a',
    name: 'Haut A',
    subtitle: 'Push',
    exercises: [
      { variants: [
        { id: 'dev-incline',    name: 'Développé haltères incliné', target: '4 × 8',  type: 'charge', cat: 'compose', inc: 2.5, low: 8 },
        { id: 'dev-couche-h',   name: 'Développé couché haltères',  target: '4 × 8',  type: 'charge', cat: 'compose', inc: 2.5, low: 8 },
        { id: 'dev-neutre',     name: 'Développé haltères prise neutre', target: '4 × 10', type: 'charge', cat: 'compose', inc: 2.5, low: 10,
          note: 'Prise neutre = épaule tranquille.' },
      ]},
      { variants: [
        { id: 'dev-militaire',  name: 'Développé militaire assis',  target: '3 × 8',          type: 'charge', cat: 'compose', inc: 2.5, low: 8 },
        { id: 'landmine-press', name: 'Landmine press unilatéral',  target: '3 × 10 / côté',  type: 'charge', cat: 'compose', inc: 2.5, low: 10, perSide: true,
          note: 'Trajectoire oblique : très toléré par l\'épaule.' },
        { id: 'dev-uni-debout', name: 'Développé unilatéral debout', target: '3 × 8 / côté',  type: 'charge', cat: 'compose', inc: 2.5, low: 8, perSide: true },
      ]},
      { variants: [
        { id: 'elev-lat',       name: 'Élévations latérales',       target: '3 × 12', type: 'charge', cat: 'isolation', inc: 1, low: 12 },
        { id: 'elev-lat-cable', name: 'Élévations latérales câble', target: '3 × 15', type: 'charge', cat: 'isolation', inc: 1, low: 15 },
        { id: 'elev-y',         name: 'Élévations Y banc incliné',  target: '3 × 12', type: 'charge', cat: 'isolation', inc: 1, low: 12 },
      ]},
      // Coiffe : slot FIXE — santé épaule, la constance prime.
      { variants: [
        { id: 'rot-ext',        name: 'Rotation externe épaule',    target: '3 × 12 / côté', type: 'charge', cat: 'coiffe', inc: 1, low: 12, perSide: true },
      ]},
      { variants: [
        { id: 'dips',           name: 'Dips / pompes lestées',      target: '3 × 10', type: 'charge', cat: 'compose', inc: 2.5, low: 10 },
        { id: 'pompes-deficit', name: 'Pompes déficit lestées',     target: '3 × 10', type: 'charge', cat: 'compose', inc: 2.5, low: 10 },
        { id: 'dev-serre',      name: 'Développé serré haltères',   target: '3 × 10', type: 'charge', cat: 'compose', inc: 2.5, low: 10 },
      ]},
      { variants: [
        { id: 'planche',        name: 'Planche',                    target: '3 × 40 s', type: 'hold', low: 40 },
        { id: 'planche-lestee', name: 'Planche lestée',             target: '3 × 30 s', type: 'hold', low: 30,
          note: 'Charge fixe sur le dos : progresse en secondes.' },
        { id: 'hollow-hold',    name: 'Hollow hold',                target: '3 × 30 s', type: 'hold', low: 30 },
      ]},
    ],
  },
  {
    id: 'haut-b',
    name: 'Haut B',
    subtitle: 'Pull',
    exercises: [
      { variants: [
        { id: 'tirage-h',       name: 'Tirage horizontal',          target: '4 × 8',         type: 'charge', cat: 'compose', inc: 2.5, low: 8 },
        { id: 'rowing-halt',    name: 'Rowing haltère unilatéral',  target: '4 × 10 / côté', type: 'charge', cat: 'compose', inc: 2.5, low: 10, perSide: true },
        { id: 'rowing-appui',   name: 'Rowing buste en appui',      target: '4 × 10',        type: 'charge', cat: 'compose', inc: 2.5, low: 10 },
      ]},
      { variants: [
        { id: 'tractions',      name: 'Tractions / tirage vertical', target: '3 × 8',  type: 'charge', cat: 'compose', inc: 2.5, low: 8 },
        { id: 'tractions-neutre', name: 'Tractions prise neutre',    target: '3 × 8',  type: 'charge', cat: 'compose', inc: 2.5, low: 8,
          note: 'Prise neutre = épaule tranquille.' },
        { id: 'tirage-large',   name: 'Tirage vertical prise large', target: '3 × 10', type: 'charge', cat: 'compose', inc: 2.5, low: 10 },
      ]},
      // Face pull : slot FIXE — santé épaule.
      { variants: [
        { id: 'face-pull',      name: 'Face pull',                  target: '3 × 15', type: 'charge', cat: 'isolation', inc: 2.5, low: 15 },
      ]},
      // Coiffe : slot FIXE.
      { variants: [
        { id: 'rot-couche',     name: 'Rotation int/ext couché',    target: '3 × 10 / côté', type: 'charge', cat: 'coiffe', inc: 1, low: 10, perSide: true },
      ]},
      { variants: [
        { id: 'curl',           name: 'Curl biceps',                target: '3 × 10', type: 'charge', cat: 'isolation', inc: 2.5, low: 10 },
        { id: 'curl-marteau',   name: 'Curl marteau',               target: '3 × 10', type: 'charge', cat: 'isolation', inc: 2.5, low: 10 },
        { id: 'curl-incline',   name: 'Curl incliné',               target: '3 × 12', type: 'charge', cat: 'isolation', inc: 2.5, low: 12 },
      ]},
      { variants: [
        { id: 'dead-bug',       name: 'Dead bug',                   target: '3 × 10 / côté', type: 'reps', low: 10, perSide: true },
        { id: 'bird-dog',       name: 'Bird dog lent',              target: '3 × 10 / côté', type: 'reps', low: 10, perSide: true },
        { id: 'releve-jambes',  name: 'Relevés de jambes suspendu', target: '3 × 8',         type: 'reps', low: 8 },
      ]},
      { variants: [
        { id: 'gainage-lat',    name: 'Gainage latéral',            target: '2 × 30 s / côté', type: 'hold', low: 30, perSide: true },
        { id: 'copenhagen',     name: 'Copenhagen plank (genou)',   target: '2 × 20 s / côté', type: 'hold', low: 20, perSide: true,
          note: 'Adducteurs : précieux pour le foot.' },
      ]},
    ],
  },
  {
    id: 'mobilite',
    name: 'Mobilité',
    subtitle: 'Hanches / Chevilles / Chaîne post.',
    // Routine fixe : pas de rotation.
    exercises: [
      { variants: [{ id: 'etir-flechisseur', name: 'Étirement fléchisseur hanche', target: '2 × 30-45 s / côté', type: 'mob' }] },
      { variants: [{ id: 'hip-9090',         name: '90/90 hip switches',           target: '2 × 8 / côté',       type: 'mob' }] },
      { variants: [{ id: 'cossack',          name: 'Cossack squat',                target: '2 × 8 / côté',       type: 'mob' }] },
      { variants: [{ id: 'dorsiflexion',     name: 'Dorsiflexion contre mur',      target: '2 × 10 / côté',      type: 'mob' }] },
      { variants: [{ id: 'mollets-excent',   name: 'Mollets excentriques lents',   target: '3 × 12',             type: 'mob' }] },
      { variants: [{ id: 'equilibre',        name: 'Équilibre surface instable',   target: '2 × 30 s / côté',    type: 'mob' }] },
      { variants: [{ id: 'etir-ischios',     name: 'Étirement ischios actif',      target: '2 × 30 s / côté',    type: 'mob' }] },
      { variants: [{ id: 'good-morning',     name: 'Good morning léger',           target: '2 × 10',             type: 'mob' }] },
      { variants: [{ id: 'rdl-tempo',        name: 'RDL tempo lent',               target: '2 × 8',              type: 'mob' }] },
    ],
  },
];

// Index id -> exercice (toutes variantes confondues), pratique pour l'historique.
const EXERCISES_BY_ID = {};
for (const s of PROGRAM)
  for (const slot of s.exercises)
    for (const e of slot.variants)
      EXERCISES_BY_ID[e.id] = { ...e, sessionId: s.id };
