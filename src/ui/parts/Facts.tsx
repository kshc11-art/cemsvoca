// 이름과 값의 줄. 가져오기 미리 보기와 덱의 수가 함께 쓴다.
import type { ReactNode } from 'react';

export const Facts = ({ children }: { children: ReactNode }) => <dl className="facts">{children}</dl>;
export const Fact = ({ name, value }: { name: ReactNode; value: ReactNode }) => <div><dt>{name}</dt><dd>{value}</dd></div>;
