import { useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { medalKindLabels, type MedalWorkflow } from "../lib/medal-workflows";
import { Field, Notice } from "./ui";

const palettes = {
  navy: {
    label: "Azul e dourado",
    face: "#12294E",
    shadow: "#203C66",
    edge: "#F4BA54",
    ink: "#FFF4CE",
  },
  wine: {
    label: "Vinho e cobre",
    face: "#571D3A",
    shadow: "#793758",
    edge: "#F2AC7F",
    ink: "#FFEEE2",
  },
  pine: {
    label: "Verde e dourado",
    face: "#184638",
    shadow: "#275E4A",
    edge: "#E1C470",
    ink: "#FFF7D5",
  },
};

const symbols = { star: "Estrela", cross: "Cruz", mountain: "Montanha" };
type Palette = keyof typeof palettes;
type SymbolName = keyof typeof symbols;

function drawLabel(
  context: CanvasRenderingContext2D,
  text: string,
  y: number,
  size: number,
  maxWidth: number,
) {
  context.font = `bold ${size}px Georgia, serif`;
  while (context.measureText(text).width > maxWidth && size > 23) {
    context.font = `bold ${--size}px Georgia, serif`;
  }
  context.fillText(text, 320, y, maxWidth);
}

function drawSymbol(context: CanvasRenderingContext2D, symbol: SymbolName) {
  context.save();
  context.translate(320, 222);
  if (symbol === "cross") {
    context.fillRect(-15, -56, 30, 112);
    context.fillRect(-48, -26, 96, 28);
  } else if (symbol === "mountain") {
    context.beginPath();
    context.moveTo(-74, 35);
    context.lineTo(-17, -34);
    context.lineTo(15, 6);
    context.lineTo(40, -21);
    context.lineTo(83, 35);
    context.closePath();
    context.fill();
  } else {
    context.beginPath();
    for (let index = 0; index < 10; index++) {
      const angle = (Math.PI * index) / 5 - Math.PI / 2;
      const radius = index % 2 === 0 ? 64 : 29;
      context.lineTo(radius * Math.cos(angle), radius * Math.sin(angle));
    }
    context.closePath();
    context.fill();
  }
  context.restore();
}

function drawMedal(
  canvas: HTMLCanvasElement,
  title: string,
  subtitle: string,
  kind: string,
  palette: Palette,
  symbol: SymbolName,
) {
  const context = canvas.getContext("2d");
  if (!context) return;
  const colors = palettes[palette];
  context.clearRect(0, 0, 640, 640);

  // Ribbons have open notches and a transparent margin for the profile display.
  context.fillStyle = colors.shadow;
  for (const direction of [-1, 1]) {
    context.save();
    context.translate(320, 463);
    context.rotate(direction * (Math.PI * 0.12));
    context.beginPath();
    context.moveTo(-57, -62);
    context.lineTo(57, -62);
    context.lineTo(57, 146);
    context.lineTo(0, 111);
    context.lineTo(-57, 146);
    context.closePath();
    context.fill();
    context.lineWidth = 5;
    context.strokeStyle = colors.edge;
    context.stroke();
    context.restore();
  }

  const surface = context.createLinearGradient(100, 80, 510, 490);
  surface.addColorStop(0, colors.shadow);
  surface.addColorStop(1, colors.face);
  context.fillStyle = surface;
  context.beginPath();
  context.arc(320, 282, 233, 0, 2 * Math.PI);
  context.fill();
  context.strokeStyle = colors.edge;
  context.lineWidth = 17;
  context.stroke();
  context.beginPath();
  context.arc(320, 282, 209, 0, 2 * Math.PI);
  context.lineWidth = 3;
  context.stroke();

  context.fillStyle = colors.edge;
  drawSymbol(context, symbol);
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillStyle = colors.ink;
  drawLabel(context, title, 324, 44, 383);
  drawLabel(context, subtitle, 370, 26, 342);
  context.fillStyle = colors.edge;
  context.fillRect(293, 401, 54, 2);
  drawLabel(context, kind.toLocaleUpperCase("pt-BR"), 436, 26, 244);
}

export function MedalTemplateDesigner({
  workflow,
  onAdd,
  disabled,
}: {
  workflow: MedalWorkflow;
  onAdd: (file: File) => void;
  disabled: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [title, setTitle] = useState(workflow.title.slice(0, 42));
  const [subtitle, setSubtitle] = useState(workflow.event.name.slice(0, 52));
  const [palette, setPalette] = useState<Palette>("navy");
  const [symbol, setSymbol] = useState<SymbolName>("star");
  const [error, setError] = useState("");
  const [generating, setGenerating] = useState(false);
  const kind = medalKindLabels[workflow.kind];

  useEffect(() => {
    if (canvas.current)
      drawMedal(
        canvas.current,
        title.trim(),
        subtitle.trim(),
        kind,
        palette,
        symbol,
      );
  }, [title, subtitle, kind, palette, symbol]);

  function exportFile() {
    if (!canvas.current || generating || disabled) return;
    setError("");
    setGenerating(true);
    canvas.current.toBlob((image) => {
      setGenerating(false);
      if (image)
        onAdd(new File([image], "modelo-medalha.png", { type: "image/png" }));
      else
        setError(
          "A prévia não pôde ser transformada em arquivo. Tente novamente.",
        );
    }, "image/png");
  }

  return (
    <section className="medal-template">
      <div className="medal-dialog-flow">
        <h3>Editor de medalha</h3>
        <Field label="Título na arte">
          <input
            value={title}
            maxLength={42}
            onChange={(event) => setTitle(event.target.value)}
          />
        </Field>
        <Field label="Segunda linha na arte">
          <input
            value={subtitle}
            maxLength={52}
            onChange={(event) => setSubtitle(event.target.value)}
          />
        </Field>
        <div className="medal-form-grid">
          <Field label="Cores do modelo">
            <select
              value={palette}
              onChange={(event) => setPalette(event.target.value as Palette)}
            >
              {Object.entries(palettes).map(([value, option]) => (
                <option key={value} value={value}>
                  {option.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Símbolo da medalha">
            <select
              value={symbol}
              onChange={(event) => setSymbol(event.target.value as SymbolName)}
            >
              {Object.entries(symbols).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
        </div>
        {error && <Notice>{error}</Notice>}
        <button
          type="button"
          className="button outline medal-action"
          disabled={disabled || generating || !title.trim()}
          onClick={exportFile}
        >
          <Plus size={16} aria-hidden="true" /> Adicionar aos modelos
        </button>
      </div>
      <canvas
        ref={canvas}
        width={640}
        height={640}
        role="img"
        aria-label={`Prévia da medalha ${title} de ${kind}`}
      />
    </section>
  );
}
