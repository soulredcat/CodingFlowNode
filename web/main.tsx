import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import '@fontsource-variable/jetbrains-mono'
import '@xyflow/react/dist/base.css'
import './styles/base.css'
import './styles/dialogs.css'
import './styles/workspace.css'
import './styles/map.css'
import './styles/calls.css'
import './styles/routes.css'
import './styles/areas.css'
import App from './ui/shell/App'

createRoot(document.getElementById('root')!).render(<App />)
