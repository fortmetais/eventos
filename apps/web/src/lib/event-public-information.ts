export interface EventPublicInformation {
  contactEmail: string;
  departure: {
    date: string;
    time: string;
    location: string;
  };
  packingList: string[];
  preparation: {
    title: string;
    text: string;
  }[];
}

// Orientações do cartaz do 3º FAC, confirmadas pela organização.
// O evento e a paróquia são conferidos abaixo para não reutilizá-las em outras edições.
const FAC_PUBLIC_INFORMATION: EventPublicInformation = {
  contactEmail: "contato@facnsaloanda.com.br",
  departure: {
    date: "05/02/2027",
    time: "06:00",
    location: "Quadra Esportiva do Colégio Santa Edwiges (colégio das irmãs)",
  },
  packingList: [
    "Colchonete ou colchão não muito grosso.",
    "Lençol, cobertor e travesseiro.",
    "Camiseta branca (não precisa ser nova).",
    "Trocas de roupa para 5 dias.",
    "Agasalho.",
    "2 pares de tênis (Crocs somente para o banho).",
    "Toalhas de banho.",
    "Sabonete, escova e creme dental.",
    "Boné, repelente e lanterna.",
    "Capa de chuva.",
    "Bíblia e terço.",
    "Calça e calçado extra reservados para a missa de encerramento.",
  ],
  preparation: [
    {
      title: "Roupas para as atividades",
      text: "Use roupas adequadas às atividades. O cartaz orienta evitar minissaias, shorts curtos ou largos, blusas curtas, decotadas ou cavadas e regatas, para não causar desconforto durante as atividades físicas.",
    },
    {
      title: "Aparelhos eletrônicos",
      text: "É proibido levar celular, notebook, relógio, tablet e outros aparelhos eletrônicos.",
    },
    {
      title: "Medicação controlada",
      text: "A medicação controlada deve ficar fora da mala, identificada com nome, dose e horários, conforme as orientações do cartaz. Haverá uma equipe responsável por esse cuidado.",
    },
  ],
};

export function getEventPublicInformation(event: {
  id: string;
  organization?: { id: string };
}): EventPublicInformation | null {
  if (
    event.id !== "ab179ba5-9954-449f-90ae-c90982aa839d" ||
    event.organization?.id !== "63b738e5-8a03-4a3b-a749-752f9f26c2ca"
  ) {
    return null;
  }

  return FAC_PUBLIC_INFORMATION;
}
