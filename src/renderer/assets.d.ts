// Vite 가 그림 파일을 주소 문자열로 바꿔 준다(앱 안에 들어간다 — 웹에서 받지 않음)
declare module '*.png' {
  const src: string;
  export default src;
}
