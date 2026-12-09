const { defineConfig, globalIgnores } = require('eslint/config');
const expo = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expo,
  globalIgnores(['dist/*', 'node_modules/*', '.expo/*', 'scripts/*']),
  {
    rules: {
      // The app uses many small effects keyed on stable store functions; exhaustive-deps is kept as a warning.
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
]);
