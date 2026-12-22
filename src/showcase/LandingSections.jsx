import { useEffect, useState } from "react";
import BrandMark, { BrandTagline } from "../Brand.jsx";
import { SUPABASE_KEY, SUPABASE_URL } from "../auth.js";
import { COMPANY } from "../config.js";
import { ApprovalDemo, ScreensTabs, StudioDemo } from "./LandingDemos.jsx";
import "./landing.css";

/*
 * Parte comercial da página inicial (abaixo da demonstração 3D da primeira tela).
 * Uma seção por ferramenta, na ordem do trabalho: criar, preparar a arte (AI Studio), aprovar,
 * vender (Showcase) e organizar. As telas são do sistema de verdade, com uma gráfica de exemplo
 * (scripts/telas-pagina-inicial.mjs); o 3D ao vivo continua só na primeira tela.
 * O AI Studio ainda não está liberado para os clientes: aqui ele aparece como "Em breve".
 * No lançamento, tire o SOON_TAG e ajuste os textos e a pergunta do FAQ.
 * Planos e preços vêm do banco (list_plans): nada de preço fixo no código além do
 * aviso de carregamento. Nenhum número de cliente, depoimento ou desconto inventado.
 */

const money = (value) =>
  Number(value).toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: Number(value) % 1 ? 2 : 0 });
// "Disponível até" guarda o primeiro instante em que deixa de valer: mostra o dia anterior.
const dateBR = (iso) => new Date(Date.parse(iso) - 1).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Sao_Paulo" });

/** Planos ativos do banco (a mesma função usada em #/assinar). null = carregando, [] = falhou. */
export function usePublicPlans() {
  const [plans, setPlans] = useState(null);
  useEffect(() => {
    if (!SUPABASE_URL) {
      setPlans([]);
      return undefined;
    }
    let alive = true;
    fetch(`${SUPABASE_URL}/rest/v1/rpc/list_plans`, {
      method: "POST",
      headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json" },
      body: "{}",
    })
      .then((response) => (response.ok ? response.json() : []))
      .then((data) => alive && setPlans(Array.isArray(data) ? data : []))
      .catch(() => alive && setPlans([]));
    return () => {
      alive = false;
    };
  }, []);
  return plans;
}

/** Rola até uma seção sem mexer no endereço (o site usa o # para as rotas). */
export function scrollToSection(id) {
  const target = document.getElementById(id);
  if (!target) return;
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
}

/** Seções que aparecem no menu do topo e no rodapé: [id, nome]. */
export const LANDING_LINKS = [
  ["editor-3d", "Editor 3D"],
  ["ai-studio", "AI Studio"],
  ["aprovacao", "Aprovação"],
  ["showcase", "Vitrine"],
  ["planos", "Planos"],
  ["perguntas", "Perguntas"],
];

/** Contato comercial, antes de assinar. O suporte pelo WhatsApp continua só para assinantes. */
const SALES_LINK = `https://wa.me/${COMPANY.whatsapp}?text=${encodeURIComponent("Olá! Quero conhecer a Aval para a minha gráfica.")}`;

const SOON_TAG = <span className="ld-tag">Em breve</span>;

/** Resumo de tudo, logo abaixo da primeira tela. Cada item leva à seção dele. */
const TOOLS = [
  { to: "editor-3d", icon: "fa-shirt", title: "Editor 3D", text: "Monte a camisa com cores, logos, nomes e números." },
  { to: "ai-studio", icon: "fa-wand-magic-sparkles", title: "AI Studio", text: "Transforme uma imagem em arte editável.", soon: true },
  { to: "aprovacao", icon: "fa-circle-check", title: "Aprovação pelo site", text: "O cliente abre o link e aprova ou pede alteração." },
  { to: "showcase", icon: "fa-store", title: "Vitrine da gráfica", text: "Seu catálogo em 3D, com link e QR Code." },
  { to: "showcase", icon: "fa-whatsapp", brand: true, title: "Contato no WhatsApp", text: "O interessado chama direto no seu número." },
  { to: "organizacao", icon: "fa-table-columns", title: "Pedidos e produção", text: "Da resposta do cliente até a entrega." },
];

const EDITOR_POINTS = [
  ["Sete modelos reais", "Manga curta, polo, manga longa e regata de basquete, no masculino e no feminino."],
  ["Arte em cada parte", "Frente, costas e mangas, com tamanho, posição e giro. Aceita PNG, JPG, WEBP e SVG."],
  ["Apresentação pronta", "Cenário e iluminação para mostrar a camisa, com imagem para baixar."],
  ["Arquivos para produzir", "Medidas da sua gráfica, folha de produção em PDF e as peças para impressão."],
];

const SHOWCASE_STEPS = ["Escolha os modelos que já criou no editor", "Publique e compartilhe o link ou o QR Code", "O cliente vê em 3D e toca em “Quero uma dessa”", "A conversa abre no WhatsApp da sua gráfica"];

const FAQ = [
  [
    "O que é o AI Studio e quando chega?",
    "É a ferramenta que transforma uma imagem em arte editável, com textos, logo e fundo em camadas separadas. Ela está em fase de testes e ainda não faz parte do teste grátis nem dos planos. A data e as condições serão avisadas no lançamento.",
  ],
  ["Preciso instalar algum programa?", "Não. A Aval funciona no navegador do computador e do celular. Seus clientes também não instalam nada."],
  [
    "Como funciona o teste grátis?",
    "São 3 dias contados da primeira entrada, sem cartão e sem cobrança automática. Um teste por gráfica. Se assinar, tudo o que você fez no teste continua lá, e o período pago começa no dia do pagamento.",
  ],
  [
    "Como crio minha primeira camisa?",
    "Depois de entrar, abra o editor, escolha o modelo e as cores e envie as artes (logo, patrocinadores, nomes e números). Um guia na tela mostra cada passo na primeira vez.",
  ],
  [
    "Como compartilho com meus clientes?",
    "No editor, gere o link de apresentação e mande pelo WhatsApp ou e-mail. O cliente vê a camisa em 3D e responde por ali.",
  ],
  [
    "Como funciona o Showcase?",
    "É a vitrine pública da sua gráfica. Você escolhe quais projetos do editor entram nela, dá nome, descrição e categoria, e publica. Ela ganha um endereço próprio e um QR Code para divulgar. O Showcase está incluído em todos os planos, sem limite de modelos.",
  ],
  ["O cliente precisa criar uma conta?", "Não. Tanto o link de aprovação quanto a vitrine abrem direto, sem cadastro."],
  [
    "Como o cliente entra em contato?",
    "Na vitrine, pelos botões \"Quero uma dessa\" e \"Fazer uma encomenda\", que abrem o WhatsApp da sua gráfica com o nome do modelo já escrito. No link de aprovação, ele aprova ou pede alteração na própria página e você vê a resposta no painel.",
  ],
  [
    "Posso usar meu próprio WhatsApp?",
    "Sim, e é obrigatório: a vitrine só é publicada com o WhatsApp da sua gráfica. As mensagens dos clientes vão direto para você, nunca para a Aval.",
  ],
  [
    "Posso ocultar modelos?",
    "Sim. Você oculta, mostra de novo, reordena ou tira um modelo da vitrine quando quiser. Tirar da vitrine não apaga o projeto.",
  ],
  ["Posso cancelar?", "Sim, quando quiser, em Minha conta. Nada mais é cobrado e o acesso segue até o fim do período já pago."],
  [
    "Meus projetos continuam salvos?",
    "Sim. Projetos, versões e artes ficam guardados na sua conta. Se a assinatura for bloqueada por falta de pagamento, eles ficam guardados por 60 dias.",
  ],
];

function Section({ id, className = "", title, lead, tag, children }) {
  return (
    <section id={id} className={`ld-section ${className}`} aria-labelledby={`${id}-title`}>
      <div className="ld-wrap">
        {tag}
        <h2 id={`${id}-title`} className="ld-title">
          {title}
        </h2>
        {lead && <p className="ld-lead">{lead}</p>}
        {children}
      </div>
    </section>
  );
}

function PlanCard({ plan, cycle }) {
  const yearly = cycle === "anual" && plan.price_yearly;
  const founder = plan.id === "fundador" || plan.available_until || plan.spots_left != null;
  const features = [
    plan.seat_limit ? `Até ${plan.seat_limit} ${plan.seat_limit === 1 ? "pessoa" : "pessoas"} na equipe` : "Equipe sem limite de pessoas",
    plan.max_active_orders ? `Até ${plan.max_active_orders} projetos ativos` : "Projetos ilimitados",
    "Editor 3D e link de aprovação",
    "Showcase incluído, sem limite de modelos",
  ];
  if (plan.device_limit) features.push(`Até ${plan.device_limit} aparelhos conectados por pessoa`);
  return (
    <li className={`ld-plan ${founder ? "is-founder" : ""}`}>
      <h3>{plan.name}</h3>
      {plan.description && <p className="ld-plan-desc">{plan.description}</p>}
      <p className="ld-price">
        {yearly ? (
          <>
            <strong>{money(plan.price_yearly)}</strong>
            <span>/ano</span>
            <small>equivale a {money(Math.round((plan.price_yearly / 12) * 100) / 100)}/mês</small>
          </>
        ) : (
          <>
            <strong>{money(plan.price)}</strong>
            <span>/mês</span>
            {plan.price_yearly ? <small>ou {money(plan.price_yearly)}/ano</small> : null}
          </>
        )}
      </p>
      {founder && (
        <p className="ld-founder">
          Condição de lançamento: o preço fica travado enquanto a assinatura estiver ativa.
          {plan.available_until ? ` Disponível até ${dateBR(plan.available_until)}.` : ""}
          {plan.spots_left != null ? ` Vagas restantes: ${plan.spots_left}.` : ""}
        </p>
      )}
      <ul className="ld-features">
        {features.map((text) => (
          <li key={text}>
            <i className="fa-solid fa-check" aria-hidden="true" /> {text}
          </li>
        ))}
      </ul>
      <a className="ld-btn" href={`#/assinar?plano=${encodeURIComponent(plan.id)}&ciclo=${yearly ? "anual" : "mensal"}`}>
        Assinar o {plan.name}
      </a>
    </li>
  );
}

function Plans({ plans }) {
  const [cycle, setCycle] = useState("mensal");
  const hasYearly = (plans || []).some((plan) => plan.price_yearly);
  return (
    <Section
      id="planos"
      className="ld-plans-section"
      title="Planos"
      lead="Comece com 3 dias grátis, sem cartão. Depois, pague no Pix, no cartão ou no boleto. Todos os planos têm o editor 3D, o link de aprovação e o Showcase."
    >
      {hasYearly && (
        <div className="ld-cycle" role="radiogroup" aria-label="Forma de cobrança">
          {[
            ["mensal", "Mensal"],
            ["anual", "Anual (12 meses pelo preço de 10)"],
          ].map(([id, label]) => (
            <button key={id} type="button" role="radio" aria-checked={cycle === id} className={cycle === id ? "is-on" : ""} onClick={() => setCycle(id)}>
              {label}
            </button>
          ))}
        </div>
      )}
      {plans === null && <p className="ld-muted">Carregando os planos…</p>}
      {plans && plans.length === 0 && (
        <p className="ld-muted">
          Não foi possível carregar os planos agora. <a href="#/assinar">Ver os planos na página de assinatura</a>.
        </p>
      )}
      {plans && plans.length > 0 && (
        <ul className="ld-plans">
          {plans.map((plan) => (
            <PlanCard key={plan.id} plan={plan} cycle={cycle} />
          ))}
        </ul>
      )}
      <p className="ld-muted ld-center">
        <a className="ld-btn ld-btn-main" href="#/teste">
          Testar grátis por 3 dias <i className="fa-solid fa-arrow-right" aria-hidden="true" />
        </a>
      </p>
    </Section>
  );
}

/** Tela real do sistema (gráfica de exemplo). */
function Screen({ name, alt, phone = false }) {
  return (
    <img
      className={`ld-screen ${phone ? "is-phone" : ""}`}
      src={`${import.meta.env.BASE_URL || "/"}landing/${name}.webp`}
      alt={alt}
      width={phone ? 390 : 1280}
      height={phone ? 780 : 800}
      loading="lazy"
      decoding="async"
    />
  );
}

export default function LandingSections({ plans }) {
  return (
    <div className="ld" id="conheca">
      <section id="ferramentas" className="ld-section ld-tools-section" aria-labelledby="ferramentas-title">
        <div className="ld-wrap">
          <h2 id="ferramentas-title" className="ld-title">
            Do primeiro desenho até a entrega.
          </h2>
          <p className="ld-lead">Feito para malharia, sublimação, serigrafia e quem vende uniforme.</p>
          <ul className="ld-tools">
            {TOOLS.map((tool) => (
              <li key={tool.title}>
                <button type="button" onClick={() => scrollToSection(tool.to)}>
                  <i className={`${tool.brand ? "fa-brands" : "fa-solid"} ${tool.icon}`} aria-hidden="true" />
                  <span>
                    <strong>
                      {tool.title} {tool.soon && SOON_TAG}
                    </strong>
                    <small>{tool.text}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <Section
        id="editor-3d"
        title="A camisa pronta em 3D, antes de produzir."
        lead="Escolha o modelo, pinte cada parte e aplique a arte. O que você vê girando na tela é o que o cliente vai receber no link."
      >
        <Screen name="editor" alt="Editor 3D da Aval com uma camisa laranja, escudo, nome do time e número" />
        <dl className="ld-points">
          {EDITOR_POINTS.map(([title, text]) => (
            <div key={title}>
              <dt>{title}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
      </Section>

      <Section
        id="ai-studio"
        tag={SOON_TAG}
        title="AI Studio: a imagem do cliente vira arte editável."
        lead="O cliente mandou só um print? A inteligência artificial separa textos, logo e fundo em camadas. Você troca o que precisar e aplica na camisa 3D."
      >
        <StudioDemo />
      </Section>

      <Section
        id="aprovacao"
        title="O cliente aprova direto no site."
        lead="Você manda um link. Ele abre no celular, sem instalar nada e sem criar conta, gira a camisa e responde. Experimente:"
      >
        <ApprovalDemo />
      </Section>

      <Section
        id="showcase"
        title="Uma vitrine que traz o cliente para o seu WhatsApp."
        lead="Seus modelos em um catálogo 3D com o nome da sua gráfica. As mensagens vão direto para o seu número, já com o modelo escolhido."
      >
        <div className="ld-showcase-body">
          <ol className="ld-flow">
            {SHOWCASE_STEPS.map((text, index) => (
              <li key={text}>
                <span className="ld-step-n" aria-hidden="true">
                  {index + 1}
                </span>
                {text}
              </li>
            ))}
          </ol>
          <div className="ld-phones">
            <Screen name="vitrine-celular" phone alt="Vitrine de uma gráfica no celular, com três modelos de camisa" />
            <Screen name="vitrine-modelo-celular" phone alt="Modelo aberto em 3D na vitrine, com os botões Quero uma dessa e Fazer uma encomenda" />
          </div>
        </div>
      </Section>

      <Section
        id="organizacao"
        title="Pedidos, respostas e produção no mesmo painel."
        lead="Cada resposta do cliente vira um aviso e fica guardada no projeto, com data e versão."
      >
        <ScreensTabs />
      </Section>

      <Plans plans={plans} />

      <Section id="perguntas" title="Perguntas frequentes">
        <div className="ld-faq">
          {FAQ.map(([question, answer]) => (
            <details key={question}>
              <summary>{question}</summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
      </Section>

      <section className="ld-final" aria-labelledby="ld-final-title">
        <div className="ld-wrap">
          <h2 id="ld-final-title" className="ld-title">
            Mostrou. Aprovou. Produziu.
          </h2>
          <p className="ld-lead">Teste a Aval por 3 dias com os seus próprios projetos. Sem cartão.</p>
          <div className="ld-final-actions">
            <a className="ld-btn ld-btn-main" href="#/teste">
              Testar grátis por 3 dias <i className="fa-solid fa-arrow-right" aria-hidden="true" />
            </a>
            <a className="ld-btn" href="#/entrar">
              Já sou cliente: entrar
            </a>
          </div>
        </div>
        <div className="ld-contact">
          <p>Ficou com alguma dúvida antes de começar?</p>
          <a href={SALES_LINK} target="_blank" rel="noopener noreferrer">
            <i className="fa-brands fa-whatsapp" aria-hidden="true" /> Falar com a Aval
          </a>
          <a href="https://www.instagram.com/aval.group" target="_blank" rel="noopener noreferrer">
            <i className="fa-brands fa-instagram" aria-hidden="true" /> @aval.group
          </a>
        </div>
        <footer className="ld-footer">
          <span className="ld-footer-brand">
            <BrandMark height={22} />
            <BrandTagline />
          </span>
          <nav className="ld-footer-links" aria-label="Rodapé">
            {LANDING_LINKS.map(([id, label]) => (
              <button key={id} type="button" onClick={() => scrollToSection(id)}>
                {label}
              </button>
            ))}
            <a href="#/entrar">Entrar</a>
            <a href="#/teste">Criar conta</a>
          </nav>
        </footer>
      </section>
    </div>
  );
}
