import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tsconfigPaths from "vite-tsconfig-paths";
import tagger from "@dhiwise/component-tagger";
import geminiChat from "./api/chat.cjs";

const geminiApiPlugin = () => ({
  name: "gemini-chat-api",
  configureServer(server) {
    server.middlewares.use("/api/chat", geminiChat);
  },
  configurePreviewServer(server) {
    server.middlewares.use("/api/chat", geminiChat);
  }
});

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  // Load secrets for the local server middleware only. They are never added to the client bundle.
  Object.assign(process.env, loadEnv(mode, process.cwd(), ""));
  return {
  // This changes the out put dir from dist to build
  // comment this out if that isn't relevant for your project
  build: {
    outDir: "build",
    chunkSizeWarningLimit: 2000,
  },
  plugins: [geminiApiPlugin(), tsconfigPaths(), react(), tagger()],
  server: {
    port: "4028",
    host: "0.0.0.0",
    strictPort: true,
    allowedHosts: ['.amazonaws.com', '.builtwithrocket.new']
  }
  };
});
