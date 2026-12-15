import { defineConfig } from 'vite';

// Relative paths: the same build works at the domain root, in a subfolder
// (GitHub Pages) and inside a zip uploaded to itch.io / game portals.
export default defineConfig({
  base: './',
});
