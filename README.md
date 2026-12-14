Apex Drive 3D
Apex Drive 3D is a browser-based 3D driving simulator focused on free-roam driving and a manual-transmission driving experience. It is built with React, TypeScript, Three.js, Vite, and Rapier 3D physics.
Features
3D free-roam driving environment
Manual transmission with park, reverse, neutral, and six forward gears
Clutch, accelerator, brake, steering, and handbrake controls
Vehicle telemetry dashboard, including speed, RPM, fuel, and engine temperature
Chase, cockpit, and free-look camera modes
On-foot mode with controls for moving around and returning to the car
Minimap and road-surface information
Headlights, turn signals, horn, and other vehicle controls
Custom vehicle model importer with support for .GLB, .GLTF, .FBX, and .OBJ models (OBJ can use an accompanying .MTL file)
Custom engine audio import for .WAV, .MP3, and .OGG files
Local browser storage for settings and imported vehicle/audio data
Touch-friendly controls for mobile browsers, alongside keyboard controls
Play Online
Open the deployed website in a modern browser:
https://racing-game-indol-five.vercel.app
The simulator runs as a web app. There is no Android APK installer in this repository; on a phone, open the website in your browser. You can optionally use your browser's Add to Home screen feature for a home-screen shortcut.
Run Locally
Requirements
Node.js (use a current LTS release)
npm, which is included with Node.js
A modern browser with WebGL support
Installation
Download the source ZIP from the GitHub repository and extract it, or clone the repository:
git clone https://github.com/Skrillexed/racing-gamed.git
Open a terminal in the extracted project folder (the folder containing package.json).
Install the project dependencies:
npm install
Start the development server:
npm run dev
Open the local address printed by Vite in your browser. The project script uses port 3000 by default, so it is usually:
http://localhost:3000
To create a production build locally:
npm run build
Vite writes the production files to the dist/ folder. To preview that build locally:
npm run preview
Deploy to Vercel
Push the project source to a GitHub repository.
Sign in to Vercel and choose Add New → Project.
Import the GitHub repository containing Apex Drive 3D.
Use the following build settings (Vercel will often detect Vite automatically):
Framework Preset: Vite
Install Command: npm install
Build Command: npm run build
Output Directory: dist
Select Deploy. Vercel will provide a public website URL when the deployment finishes.
For later updates, push your changes to the branch connected to the Vercel project (commonly main). Vercel will create a new deployment automatically.
Controls
Keyboard
Action
Key
Start/stop engine ignition
I
Clutch
Shift
Accelerate
W or ↑
Brake
S or ↓
Steer
A / D
Handbrake
Space
Exit / enter vehicle
F
Change camera
C
Cycle headlights
L
Left / right turn signals
[ / ]
Reset vehicle
X
Select gears
1–6, R, N, P
Mobile
Use the on-screen steering, pedal, shifter, and vehicle buttons. Some controls and panels can be opened or collapsed through the in-game interface.
Basic Driving Guide
Press START (or I) to turn on the engine.
Press and hold the clutch (Shift on keyboard).
Select first gear (1).
Gradually release the clutch while applying the accelerator (W / ↑).
Use the brake and steering controls to slow down and turn. Use the handbrake when needed.
The manual transmission is designed around clutch use when changing gears. If the car does not move as expected, check the selected gear, clutch, ignition, and pedal inputs.
Importing Custom Vehicles and Engine Audio
Open the vehicle importer from the in-game dashboard or settings.
Supported vehicle model formats: .GLB, .GLTF, .FBX, and .OBJ. For OBJ models, include the matching .MTL and texture files when the model uses them. Some GLTF models may also require their referenced .BIN and texture files; a single .GLB file is often easier to import.
Open the engine-sound importer to add a .WAV, .MP3, or .OGG audio file.
Imported models, audio, and settings are stored in the browser on the device where they were imported. They are not automatically uploaded to GitHub or shared with other visitors.
Troubleshooting
The page is blank or the 3D scene does not appear: Update your browser, check that WebGL is enabled, and try a browser/device with WebGL support.
The local server does not start: Confirm that Node.js and npm are installed, run npm install again, and check whether port 3000 is already in use.
A custom model does not load: Confirm that the file is one of the supported formats and include required companion material, texture, or buffer files. Try exporting it as an uncompressed .GLB if possible.
Imported settings or files are missing on another device: Custom imports and settings are saved in local browser storage, so they do not automatically transfer between devices or browsers.
A Vercel update does not appear: Check that the latest commit was pushed to the branch connected to the Vercel project, then check the project's Deployments page for the new build and its status.
Technology
React 19 and TypeScript
Vite
Three.js
Rapier 3D physics (@dimforge/rapier3d-compat)
Tailwind CSS
Lucide React icons
Project Structure
.
├── index.html
├── package.json
├── vite.config.ts
└── src/
    ├── App.tsx
    ├── components/   # HUD, controls, minimap, importers, and settings
    ├── sim/          # 3D world, vehicle physics, drivetrain, and audio
    └── types/        # Shared simulator types
License
No license is currently specified. Unless a license is added to this repository, the default copyright rules apply; please contact the project owner before redistributing or reusing the code.
