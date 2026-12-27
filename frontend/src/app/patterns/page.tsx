"use client";
// The test page of the app parts: every pattern with made-up values, to compare with design/screens/00-design-patterns.png.
// ?app=sr|dealer|shop changes the colours. It is not linked from anywhere and reads no data.
import { useEffect, useState } from "react";
import { AnswerNeeded, Btn, FigureHead, Keypad, MovedTag, PersonRing, PhotoRow, Question, Segments, Stepper, StopDot, Switch, SyncLine, TotalBar } from "@/components/app/patterns";
import { pressKey } from "@/lib/appLook";
import { useLang } from "@/lib/i18n";
import { money } from "@/lib/order";

export default function PatternsPage() {
  const { lang } = useLang();
  const [n, setN] = useState(12), [why, setWhy] = useState<"stock" | "away" | null>("stock"), [on, setOn] = useState(true), [typed, setTyped] = useState("2000"), [how, setHow] = useState<"cash" | "bkash">("cash");
  useEffect(() => {
    document.documentElement.dataset.app = new URLSearchParams(window.location.search).get("app") ?? "sr";
    return () => { delete document.documentElement.dataset.app; };
  }, []);
  const nothing = () => undefined;
  return (
    <main lang={lang}>
      <FigureHead label="Sales today" value={money(86400, lang)} note={`${money(9400, lang)} more than last Monday`} />
      <div className="ap-sheet"><div className="ap-screen space-y-6">
        <PhotoRow name="Mollah Store" fact="Station Road" photo={{ name: "Mollah Store" }} lead={<StopDot n={10} state="moved" />} right={<MovedTag days={1} />} testId="row" />
        <PhotoRow name="Modina Store" fact="Take order" lead={<StopDot n={11} state="left" />} right={<MovedTag days={2} />} />
        <PhotoRow name="Potato chips" fact="25 g" strong={money(20, lang)} photo={{ name: "Potato chips", size: 74 }} right={<Stepper product="Potato chips" qty={n} onChange={setN} />} />
        <Question label="Why no order today?" value={why} onChange={setWhy} options={[{ value: "stock", label: "Has enough stock" }, { value: "away", label: "Owner not there" }]} />
        <div className="flex gap-4"><PersonRing name="Rakib Hasan" done={9} all={14} /><PersonRing name="Jamal Uddin" done={7} all={13} tone="wait" /><PersonRing name="Sumon Mia" done={1} all={12} tone="bad" /></div>
        <AnswerNeeded name="Sumaiya Store" problem="6 km away" first={{ label: "Give to Jamal", onClick: nothing }} second={{ label: "Wednesday", onClick: nothing }} />
        <div className="space-y-2.5"><SyncLine waiting={0} refused={0} /><SyncLine waiting={3} refused={0} /><SyncLine waiting={0} refused={1} /></div>
        <Segments label="How" value={how} onChange={setHow} options={[{ value: "cash", label: "Cash" }, { value: "bkash", label: "bKash" }]} />
        <div className="flex items-center justify-between"><span className="ap-figure-xl" data-testid="typed">{money(Number(typed) || 0, lang)}</span><Switch on={on} onChange={setOn} label="On the route" /></div>
        <Keypad onKey={(k) => setTyped(pressKey(typed, k))} />
        <TotalBar count="18 items" total={money(720, lang)} action="Review" onClick={nothing} />
        <Btn icon="go">Go to shop</Btn><Btn kind="soft" icon="map">See on map</Btn><Btn kind="sun">Send order</Btn><Btn kind="bad">Reject</Btn>
      </div></div>
    </main>
  );
}
