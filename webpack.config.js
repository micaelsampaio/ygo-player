import path from "path";
import { fileURLToPath } from "url";
import MiniCssExtractPlugin from "mini-css-extract-plugin";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export default {
  mode: "development",
  entry: "./src/index.ts",
  output: {
    path: path.resolve(__dirname, "dist"),
    filename: "index.js",
    library: {
      type: "module",
    },
    clean: true,
  },
  // React and ygo-core come from the host app, so the page runs one copy of
  // each. ygo101-web aliases "ygo-core" in vite.config.ts (../ygo-core/dist, or
  // node_modules/ygo-core in docker, filled from the ygo-core image), and that
  // alias also resolves the bare import left in this bundle. three stays
  // bundled: ygo101-web does not depend on three.
  externalsType: "module",
  externals: {
    react: "react",
    "react-dom": "react-dom",
    "react-dom/client": "react-dom/client",
    "react/jsx-runtime": "react/jsx-runtime",
    "ygo-core": "ygo-core",
  },
  resolve: {
    extensions: [".ts", ".tsx", ".js", ".jsx", ".css"],
    fullySpecified: false
  },
  module: {
    rules: [
      {
        test: /\.tsx?$/,
        use: "ts-loader",
        exclude: /node_modules/,
      },
      {
        test: /\.css$/,
        use: [MiniCssExtractPlugin.loader, "css-loader"],
      },
      {
        test: /\.m?js/,
        resolve: {
          fullySpecified: false,
        },
      },
    ],
  },
  plugins: [
    new MiniCssExtractPlugin({
      filename: "style.css",
    }),
  ],
  experiments: {
    outputModule: true,
  },
};
