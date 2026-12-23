// 조합 실험실(도감)과 개발용 갤러리가 함께 쓰는 습관 조합 목록. 모두 60점(완성) 기준.
export const COMBOS = [
  { id: 'ex', name: '운동만', counts: { exercise: 60, study: 0, wake: 0 } },
  { id: 'st', name: '공부만', counts: { exercise: 0, study: 60, wake: 0 } },
  { id: 'wk', name: '일찍 일어나기만', counts: { exercise: 0, study: 0, wake: 60 } },
  { id: 'ex-st', name: '운동 + 공부', counts: { exercise: 30, study: 30, wake: 0 } },
  { id: 'ex-wk', name: '운동 + 일찍', counts: { exercise: 30, study: 0, wake: 30 } },
  { id: 'st-wk', name: '공부 + 일찍', counts: { exercise: 0, study: 30, wake: 30 } },
  { id: 'all', name: '골고루', counts: { exercise: 20, study: 20, wake: 20 } },
  { id: 'ex-main', name: '운동 위주', counts: { exercise: 40, study: 10, wake: 10 } },
  { id: 'st-main', name: '공부 위주', counts: { exercise: 10, study: 40, wake: 10 } },
  { id: 'wk-main', name: '일찍 위주', counts: { exercise: 10, study: 10, wake: 40 } },
];
