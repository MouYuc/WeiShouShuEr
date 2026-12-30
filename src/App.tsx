import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { useEffect } from 'react';
import { AppShell } from './components/layout/AppShell';
import { WelcomePage } from './pages/WelcomePage';
import { AboutPage } from './pages/AboutPage';
import { CoursesPage } from './pages/CoursesPage';
import { ImportPage } from './pages/ImportPage';
import { LearnPage } from './pages/LearnPage';
import { CompletePage } from './pages/CompletePage';
import { UserCenterPage } from './pages/UserCenterPage';
import { DiagnosticPage } from './pages/DiagnosticPage';
import { initSound, playSound } from '@/utils/soundEffects';

/** 在首次用户交互时初始化音效 AudioContext，并播放一次会话内唯一的品牌三音 */
function SoundInitializer() {
  useEffect(() => {
    const handler = () => {
      try {
        initSound();
        if (!sessionStorage.getItem('weishoushuer-motif-played')) {
          sessionStorage.setItem('weishoushuer-motif-played', '1');
          playSound('motif');
        }
      } catch (_) { /* ignore */ }
      document.removeEventListener('click', handler);
      document.removeEventListener('keydown', handler);
    };
    document.addEventListener('click', handler, { once: true });
    document.addEventListener('keydown', handler, { once: true });
  }, []);
  return null;
}

function App() {
  return (
    <BrowserRouter>
      <SoundInitializer />
      <AppShell>
        <Routes>
          <Route path="/" element={<WelcomePage />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/courses" element={<CoursesPage />} />
          <Route path="/import" element={<ImportPage />} />
          <Route path="/learn/:courseId" element={<LearnPage />} />
          <Route path="/complete/:courseId" element={<CompletePage />} />
          <Route path="/user-center" element={<UserCenterPage />} />
          <Route path="/diagnostic" element={<DiagnosticPage />} />
        </Routes>
      </AppShell>
    </BrowserRouter>
  );
}

export default App;
