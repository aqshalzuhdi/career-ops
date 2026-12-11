import { Fragment, type ReactNode } from "react";
import { applyRichParts } from "./rich-core.mjs";

export type RichPart = ReactNode | ((chunk: string) => ReactNode);

export function rich(text: string, parts: Record<string, RichPart>): ReactNode {
  return <>{applyRichParts(text, parts, (node: ReactNode, key: number) => <Fragment key={key}>{node}</Fragment>)}</>;
}
