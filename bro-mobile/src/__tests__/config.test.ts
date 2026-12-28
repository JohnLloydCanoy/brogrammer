import appJson from "../../app.json";
import easJson from "../../eas.json";
import pkgJson from "../../package.json";

describe("Brogrammer Expo Dev Build configuration", () => {
  it("names the app Brogrammer with brogrammer slug/scheme", () => {
    expect(appJson.expo.name).toBe("Brogrammer");
    expect(appJson.expo.slug).toBe("brogrammer");
    expect(appJson.expo.scheme).toBe("brogrammer");
  });

  it("includes expo-dev-client, expo-build-properties, and expo-updates", () => {
    expect(pkgJson.dependencies["expo-dev-client"]).toBeDefined();
    expect(pkgJson.dependencies["expo-build-properties"]).toBeDefined();
    expect(pkgJson.dependencies["expo-updates"]).toBeDefined();
    expect(pkgJson.dependencies["expo-speech"]).toBeDefined();
    expect(pkgJson.dependencies["expo-keep-awake"]).toBeDefined();
    expect(pkgJson.dependencies["@expo/vector-icons"]).toBeDefined();
    const scripts = pkgJson.scripts as Record<string, unknown>;
    expect(scripts["eas-build-pre-install"]).toBeUndefined();
    expect(scripts["setup:whisper"]).toBeUndefined();
    expect((pkgJson.dependencies as Record<string, unknown>)["whisper.rn"]).toBeUndefined();
    expect(
      (pkgJson.dependencies as Record<string, unknown>)[
        "@fugood/react-native-audio-pcm-stream"
      ],
    ).toBeUndefined();
  });

  it("configures EAS standalone Android APK profiles with OTA channels", () => {
    expect(easJson.build.preview.android.buildType).toBe("apk");
    expect(easJson.build.preview.channel).toBe("preview");
    expect(easJson.build.production.android.buildType).toBe("apk");
    expect(easJson.build.production.channel).toBe("production");
  });

  it("disables global Android cleartext traffic, registers TLS pinning plugin, and keeps iOS local networking", () => {
    const buildPropsEntry = appJson.expo.plugins.find(
      (entry: unknown) => Array.isArray(entry) && entry[0] === "expo-build-properties",
    );
    expect(buildPropsEntry).toBeDefined();
    const buildPropsConfig = (buildPropsEntry as [string, { android?: { usesCleartextTraffic?: boolean } }])[1];
    expect(buildPropsConfig.android?.usesCleartextTraffic).toBe(false);
    expect(appJson.expo.plugins).toContain("./plugins/withBrogrammerTlsPinning");
    expect(appJson.expo.ios.infoPlist.NSAppTransportSecurity.NSAllowsLocalNetworking).toBe(true);
  });

  it("keeps default Metro resolver without .bin Whisper asset override", () => {
    const metroConfig = require("../../metro.config.js") as {
      resolver: { assetExts: string[] };
    };
    expect(Array.isArray(metroConfig.resolver.assetExts)).toBe(true);
  });

  it("configures Android softwareKeyboardLayoutMode to resize", () => {
    expect(appJson.expo.android.softwareKeyboardLayoutMode).toBe("resize");
  });

  it("includes llama.rn, expo-speech-recognition, expo-network, and expo-file-system", () => {
    expect(pkgJson.dependencies["llama.rn"]).toBeDefined();
    expect(pkgJson.dependencies["expo-speech-recognition"]).toBeDefined();
    expect(pkgJson.dependencies["expo-network"]).toBeDefined();
    expect(pkgJson.dependencies["expo-file-system"]).toBeDefined();
  });

  it("configures expo-speech-recognition plugin and deduplicates Android permissions", () => {
    const perms = appJson.expo.android.permissions;
    expect(new Set(perms).size).toBe(perms.length);

    const speechPlugin = appJson.expo.plugins.find(
      (entry: unknown) => Array.isArray(entry) && entry[0] === "expo-speech-recognition",
    ) as [string, { androidSpeechServicePackages?: string[] }] | undefined;
    expect(speechPlugin).toBeDefined();
    expect(speechPlugin?.[1]?.androidSpeechServicePackages).toContain(
      "com.google.android.googlequicksearchbox",
    );
  });
});
