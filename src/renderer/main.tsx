// renderer 진입점. 글꼴(Pretendard)은 앱에 내장한다 — 보안 정책상 웹폰트를 받지 않는다.
import 'pretendard/dist/web/static/Pretendard-Regular.css';
import 'pretendard/dist/web/static/Pretendard-SemiBold.css';
import 'pretendard/dist/web/static/Pretendard-Bold.css';
// 큰 글씨(인사·화면 제목·카드 제목·이름)는 주아체(OFL, 2026-12-02 소유자 결정) — 역시 앱에 내장
import '@fontsource/jua/400.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';
import './styles/sidebar.css';
import './styles/full.css';
import './styles/reply.css';
import './styles/voc.css';
import './styles/voc-task.css';
import './styles/mailbox.css';
import './styles/wiki.css';
import './styles/stage3.css';
import './styles/calendar.css';
import './styles/dashboard.css';
import './styles/tools.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { WindowMode } from '../shared/types';
import { App } from './App';

/** ?mode=sidebar|full (기본 full) */
function readMode(search: string): WindowMode {
  return new URLSearchParams(search).get('mode') === 'sidebar' ? 'sidebar' : 'full';
}

const mode = readMode(window.location.search);
document.documentElement.dataset.mode = mode;
document.title = mode === 'sidebar' ? '클로버 사이드바' : '클로버';

const container = document.getElementById('root');
if (container) {
  createRoot(container).render(
    <StrictMode>
      <App mode={mode} />
    </StrictMode>,
  );
}
