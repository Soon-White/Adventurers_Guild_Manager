import {defineConfig} from '@playwright/test'
export default defineConfig({
  testDir:'./e2e',
  workers:1,
  use:{baseURL:'http://localhost:3000',viewport:{width:412,height:915},isMobile:true,hasTouch:true,
    launchOptions:{executablePath:process.env.PLAYWRIGHT_CHROMIUM||undefined}},
  webServer:{command:'npm run build && npx vite preview --host localhost --port 3000 --strictPort',
    url:'http://localhost:3000',reuseExistingServer:false}
})
