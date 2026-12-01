# Seu Estilo! — Mockup de Camiseta

This React application allows users to create mockups for t-shirt designs using React Three Fiber and Three.js. Users can upload designs, position them on a 3D model, and customize various material properties.

## Features

- Interactive 3D t-shirt model visualization
- Design image upload
- Material property customization (roughness, metalness, texture details)
- Multiple camera angles (front, back, left, right, top, bottom)
- Two shirt styles: the bundled classic shirt and a Lakers basketball top
- Uniform color on both models, with optional uploaded artwork
- Share a client-only 3D viewer link with the current settings (uploaded artwork is not included)

## How It Works

The application displays two selectable 3D shirt styles. Users can upload a
design, adjust its material properties, and view the result from different angles.

## Components

### App.jsx
The main component that manages the 3D view, model settings, and screenshot download.

### TShirtModel.jsx
Loads the bundled GLB model and applies the selected material properties and design.

### Html.jsx
Contains the control panel for uploading a design and adjusting the mockup.

## Technical Implementation

The bundled models in `public/models/masc/`, `public/models/fem/`
(`manga.glb`, `polo.glb`, `longa.glb`) and `public/models/lakers-short-sleeve.fbx` are loaded with Three.js GLTFLoader and FBXLoader, respectively. Uploaded
designs and material settings are applied to the selected model in the 3D view.
Uploaded artwork is projected once across the shirt instead of repeating on
each garment panel.

### Material Properties
Users can adjust various material properties:
- Color: Changes the base color of the model
- Roughness: Controls how rough or smooth the surface appears
- Metalness: Controls how metallic the surface appears
- Details: Adjusts the intensity of normal mapping

## Adding New Models

To add new models:
1. Create or obtain a 3D model in .glb, .gltf, or .fbx format
2. Ensure the model has proper UV mapping
3. Place the model in the `/public/models/` directory
4. Add the model to the selector in `src/Html.jsx` and `src/TShirtModel.jsx`

The `.sproj` file from the supplied folder is a proprietary project archive and
cannot be loaded directly by Three.js. Export it to `.glb`, `.gltf`, or `.fbx`
before adding it.

## Workflow

1. **Upload Design**: Click "Coloque sua camisa aqui" to select an image file
2. **Adjust Appearance**: Set the fabric color, roughness, metalness, and details
3. **View the Mockup**: Rotate the model or use the camera position buttons
4. **Download**: Save an image of the current view
![image](https://github.com/user-attachments/assets/fc6cb2cc-b845-4ed1-8ec1-eec05d84a93d)
![image](https://github.com/user-attachments/assets/fe475700-8f3b-4c16-863c-23e1b1777964)

## Requirements

- Node.js
- React
- Three.js
- React Three Fiber
- @react-three/drei

## Setup

1. Clone the repository
2. Run `npm install` to install dependencies
3. Run `npm run dev` to start the development server
4. Navigate to `http://localhost:5173` in your browser

## Project Structure

```
/src
  /components
    App.jsx         # Main application component
    Html.jsx        # Control panel component
    TShirtModel.jsx # 3D model component
    Loader.jsx      # Loading screen component
  /CSS
    index.css       # Main application styles
    htmll.css       # Control panel styles
  main.jsx          # Application entry point

/public
  /models
    /masc /fem      # manga.glb, polo.glb, longa.glb per gender
    lakers-short-sleeve.fbx # Lakers basketball top
```


![image](https://github.com/user-attachments/assets/8157a4b6-ed83-406a-a95d-fd76c38b3954)
![image](https://github.com/user-attachments/assets/2a9d8e0e-e76e-4161-b301-07bb9cf8b158)

- Add support for multiple design placements on a single model
- Implement save/load functionality for designs
- Add more material options (emissive, transparency, etc.)
- Support for texturing different parts of the model separately
- Add export functionality for rendered designs
