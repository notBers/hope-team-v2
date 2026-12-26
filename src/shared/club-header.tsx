import Image from "next/image";
import type { ReactNode } from "react";

export function ClubHeader({ children }: { children?: ReactNode }) {
  return (
    <header className="club-header">
      <div className="shell club-header-inner">
        <Image className="crest" src="/escudo.png" alt="Escudo de Leones FC" width={581} height={765} priority />
        <span>Academia Leones FC</span>
        {children ? <div className="club-header-actions">{children}</div> : null}
      </div>
    </header>
  );
}
