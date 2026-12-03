module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  testMatch: ["<rootDir>/src/__tests__/**/*.test.ts"],
  moduleNameMapper: {
    "^whisper\\.rn$": "<rootDir>/node_modules/whisper.rn/lib/commonjs/index.js",
  },
};
