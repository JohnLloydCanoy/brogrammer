import appJson from "../../app.json";
import pkgJson from "../../package.json";

describe("Brogrammer Expo Dev Build configuration", () => {
  it("names the app Brogrammer with brogrammer slug/scheme", () => {
    expect(appJson.expo.name).toBe("Brogrammer");
    expect(appJson.expo.slug).toBe("brogrammer");
    expect(appJson.expo.scheme).toBe("brogrammer");
  });

  it("includes expo-dev-client and expo-build-properties", () => {
    expect(pkgJson.dependencies["expo-dev-client"]).toBeDefined();
    expect(pkgJson.dependencies["expo-build-properties"]).toBeDefined();
  });

  it("enables Android cleartext LAN traffic and iOS local networking", () => {
    const buildPropsEntry = appJson.expo.plugins.find(
      (entry: unknown) => Array.isArray(entry) && entry[0] === "expo-build-properties",
    );
    expect(buildPropsEntry).toBeDefined();
    const buildPropsConfig = (buildPropsEntry as [string, { android?: { usesCleartextTraffic?: boolean } }])[1];
    expect(buildPropsConfig.android?.usesCleartextTraffic).toBe(true);
    expect(appJson.expo.ios.infoPlist.NSAppTransportSecurity.NSAllowsLocalNetworking).toBe(true);
  });

  it("registers .bin in Metro resolver assetExts for Whisper weights", () => {
    const metroConfig = require("../../metro.config.js") as {
      resolver: { assetExts: string[] };
    };
    expect(metroConfig.resolver.assetExts).toContain("bin");
  });
});
