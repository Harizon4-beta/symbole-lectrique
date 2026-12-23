import { useApp } from './store/app';
import { Editor } from './editor/Editor';
import { Home } from './ui/Home';

export function App() {
  const ready = useApp((s) => s.ready), open = useApp((s) => !!s.project);
  return ready ? open ? <Editor /> : <Home /> : null;
}
