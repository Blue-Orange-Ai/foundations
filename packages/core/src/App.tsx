// @ts-ignore
import React from 'react';
import '@blue-orange-ai/foundations-icons/dist/style.css';
import '@blue-orange-ai/foundations-icons/dist/icons.css';
import 'tippy.js/dist/tippy.css'
import 'animate.css';
import './App.css';
import {BrowserRouter, Route, Routes} from "react-router-dom";
import {Workspace} from "./development/workspace/Workspace";
import { ToastProvider } from './components/alerts/toast/toastcontext/ToastContext';
import {SocketWorkspace} from "./development/socket-workspace/SocketWorkspace";
import {WorkspaceLanding} from "./development/workspace-landing/WorkspaceLanding";

function App() {
  return (
      <ToastProvider>
            <BrowserRouter>
              <Routes>
                <Route path="/" element={<WorkspaceLanding />}></Route>
                <Route path="/:component" element={<WorkspaceLanding />}></Route>
              </Routes>
            </BrowserRouter>
      </ToastProvider>
  );
}

export default App;
