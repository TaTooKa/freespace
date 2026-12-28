const demoParty = {
  version: 0,
  members: {
    MARA2X: {
      id: 'MARA2X',
      name: 'Mara Vasik',
      xp: [12, 20],
      stats: {
        intellect: 50,
        physique: 30,
        dexterity: 60,
        resolve: 40,
        subterfuge: 20,
      },
      state: 'IN CONTROL',
      health: 3,
      psyche: 5,
      resources: 2,
      arc: { name: 'Revenge', progress: 12 },
      traits: ['ACE PILOT', 'HACKER', 'SHIELDS'],
      vehicleModules: ['SHIELDS'],
      challenges: [
        {
          name: 'Find the missing navigator',
          rank: 'MEDIUM',
          progress: 40,
          state: 'ACTIVE',
          crew: true,
        },
        {
          name: 'Escape the derelict',
          rank: 'SHORT',
          progress: 30,
          state: 'ACTIVE',
          crew: false,
        },
      ],
    },
    SERA5K: {
      id: 'SERA5K',
      name: 'Sera Quill',
      xp: [18, 30],
      stats: {
        intellect: 70,
        physique: 20,
        dexterity: 40,
        resolve: 60,
        subterfuge: 50,
      },
      state: 'IN A BAD SPOT',
      health: 0,
      psyche: 2,
      resources: 4,
      arc: { name: 'Duty', progress: 26 },
      traits: ['MEDIC', 'REPAIR TOOL', 'MEDBAY', 'WORKSHOP'],
      vehicleModules: ['MEDBAY', 'WORKSHOP'],
      challenges: [
        {
          name: 'Repair the damaged reactor',
          rank: 'LONG',
          progress: 65,
          state: 'ACTIVE',
          crew: true,
        },
      ],
    },
  },
};

module.exports = { demoParty };
