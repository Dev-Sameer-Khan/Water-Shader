import { Canvas } from "@react-three/fiber";
import { Experience } from "./components/Experience";
import { Leva } from "leva";

function App() {
  return (
    <>
    <Leva hidden/>
    <Canvas
      camera={{
        position: [8, 4.5, 24],
        fov: 60,
      }}
    >
      <fog attach="fog" args={["#53ac58", 50, 100]} />
      <color attach="background" args={["#53ac58"]} />
      <Experience />
    </Canvas>
    </>
  );
}

export default App;
