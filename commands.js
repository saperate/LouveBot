import 'dotenv/config';
import { InstallGlobalCommands } from './utils.js';


// Adds or removes points from a user
// Will use the active group_id (either default or switched)
const POINTS_COMMAND = {
  name: 'points',
  description: 'Add/Remove points from someone in your group!',
  options: [
    {
      type: 4,
      name: 'amount',
      description: 'Amount of points',
      required: true,
      min_value: -1000,
      max_value: 1000
    },
    {
      type: 6,
      name: 'user',
      description: 'Who will be affected',
      required: true,
      autocomplete: false
    },
    {
      type: 3,
      name: 'reason',
      description: 'Why you are adding or removing points',
      required: false,
      autocomplete: false,
      max_length: 255
    },
  ],
  type: 1,
  integration_types: [1],
  contexts: [0, 1, 2],
};


const GROUP_COMMAND = {
  name: 'group',
  description: 'Various commands for groups',
  "options": [
    {
      name: 'switch',
      description: 'Switch to another group',
      type: 2,
      options: [
        {
          name: 'temp',
          description: 'Temporarily switch to another group', //TODO clear groups after 3 hours
          options: [
            {
              type: 3,
              name: 'group_name',
              description: 'The group to switch to',
              required: true,
              autocomplete: false,
              max_length: 255
            },
          ],
          type: 1,
        },
        {
          name: 'default',
          description: 'Switches the default group',
          options: [
            {
              type: 3,
              name: 'group_name',
              description: 'The group to switch to',
              required: true,
              autocomplete: false,
              max_length: 255
            },
          ],
          type: 1,
        },
      ]
    },
    {
      name: 'create',
      description: 'Creates a new group!',
      options: [
        {
          type: 3,
          name: 'name',
          description: 'the group\'s name',
          required: true,
          autocomplete: false,
          max_length: 30
        },
        {
          type: 3,
          name: 'password',
          description: 'the group\'s password',
          required: true,
          autocomplete: false,
          max_length: 20
        },
      ],
      type: 1,
    },
    {
      name: 'join',
      description: 'Join a group!',
      options: [
        {
          type: 3,
          name: 'id',
          description: 'the group\'s id',
          required: true,
          autocomplete: false,
          max_length: 36
        },
        {
          type: 3,
          name: 'password',
          description: 'the group\'s password',
          required: true,
          autocomplete: false,
          max_length: 20
        },  
      ],
      type: 1,
    },
    {
      name: 'kick',
      description: 'Kick a user from your active (or a specified) group',
      options: [
        {
          type: 3,
          name: 'password',
          description: 'the group\'s password',
          required: true,
          autocomplete: false,
          max_length: 20
        },
        {
          type: 6,
          name: 'user',
          description: 'Who will be kicked',
          required: true,
          autocomplete: false
        },
        {
          type: 3,
          name: 'id',
          description: 'the group\'s id',
          required: false,
          autocomplete: false,
          max_length: 36
        },
      ],
      type: 1,
    }
  ],
  integration_types: [1],
  contexts: [0, 1, 2],
  type: 1,
};

// Registers the user into the system, also lets them add a display name & a password
const REGISTER_USER_COMMAND = {
  name: 'register',
  description: 'Register yourself into the database! (The only collected data is what directly concerns the points)',
  contexts: [0, 1, 2],
  type: 1,
};

// Gets the specified user's score
const SCORE_COMMAND = {
  name: 'score',
  description: 'Get various scores',
  "options": [
    {
      name: 'user',
      description: 'Get the score of a user the active group',
      "options": [
        {
          type: 6,
          name: 'user',
          description: 'Whose score are you getting (leave empty for yourself)',
          required: false,
          autocomplete: false
        }
      ],
      type: 1,
    },
    {
      name: 'group',
      description: 'Get the score of the active group',
      type: 1,
    }
  ],
  integration_types: [1],
  contexts: [0, 1, 2],
  type: 1,
};

const INFO_COMMAND = {
  name: 'info',
  description: 'General information about yourself or your groups!',
  "options": [
    {
      "name": "transactions",
      "description": "Get transactions for a user or group",
      "type": 2,
      "options": [
        {
          name: 'user',
          description: 'Get transactions for a user within your active group',
          "options": [
            {
              type: 6,
              name: 'user',
              description: 'Whose transactions are you getting (leave empty for yourself)',
              required: false,
              autocomplete: false
            },
            {
              type: 4,
              name: 'amount',
              description: 'Amount of transactions to get',
              required: false,
              min_value: 1,
              max_value: 5
            },
          ],
          type: 1,
        },
        {
          name: 'group',
          description: 'Get transactions for your active group',
          options: [
            {
              type: 4,
              name: 'amount',
              description: 'Amount of transactions to get',
              required: false,
              min_value: 1,
              max_value: 5
            },  
          ],
          type: 1,
        }
      ],
    },
    {
      name: 'user',
      description: 'Get your user info',
      type: 1,
    }
  ],
  type: 1,
  integration_types: [1],
  contexts: [0, 1, 2],
};

const ALL_COMMANDS = [
    POINTS_COMMAND, GROUP_COMMAND, REGISTER_USER_COMMAND, SCORE_COMMAND, INFO_COMMAND
];

InstallGlobalCommands(process.env.APP_ID, ALL_COMMANDS);
