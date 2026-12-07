const foundryGlobals = ['canvas', 'CONFIG', 'CONST', 'foundry', 'game', 'Hooks', 'ui'];
const browserGlobals = ['console', 'document'];

export default [{
  files: ['scripts/**/*.js', 'test/**/*.js'],
  languageOptions: {
    globals: Object.fromEntries([...foundryGlobals, ...browserGlobals].map(name => [name, 'readonly']))
  },
  rules: {
    'no-const-assign': 'error',
    'no-dupe-class-members': 'error',
    'no-dupe-keys': 'error',
    'no-undef': 'error',
    'no-unreachable': 'error',
    'no-unused-vars': ['error', { argsIgnorePattern: '^_' }]
  }
}];
