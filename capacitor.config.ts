import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.rainbowlord16.duckquack",
  appName: "Duck Quack Simulator",
  webDir: "www",
  bundledWebRuntime: false,
  server: {
    androidScheme: "https"
  },
  ios: {
    contentInset: "automatic"
  }
};

export default config;
