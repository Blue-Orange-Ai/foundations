// @ts-ignore
import React from 'react';
import '@blue-orange-ai/foundations-icons/dist/icons.css';
import 'tippy.js/dist/tippy.css'
import '@blue-orange-ai/foundations-core/dist/style.css';
// import 'animate.css';
import './App.css';
import {BrowserRouter, Route, Routes} from "react-router-dom";
import {Workspace} from "./development/workspace/Workspace";

function App() {
  return (
      <BrowserRouter>
          <Routes>
              <Route path="/" element={<Workspace />}></Route>
          </Routes>
      </BrowserRouter>
  );
}

export default App;
