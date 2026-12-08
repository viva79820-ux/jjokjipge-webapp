// 가상 사례용 모형 답변이다. 요청의 시스템 문구에서 상담사를 확인한다.
const answers = new Map([
  [
    "캐릭터 이름: 청남보살.",
    {
      conclusion: "이직 조건부터 확인하고 연인과 생활 계획을 상의해 봐요.",
      reason: "근무 시간이 달라지면 함께 쓸 수 있는 시간도 달라져요.",
      timing: "이직을 결정하기 전에 시간을 내서 이야기해 봐요.",
      advice:
        "근무 시간과 출퇴근 시간을 적고, 연인과 언제 만날 수 있을지 같이 살펴봐요.",
      suggested_questions: ["생활 계획을 어떻게 맞춰 볼까요?"],
    },
  ],
  [
    "캐릭터 이름: 쪽집게도사.",
    {
      conclusion: "서명 전에 인건비 지급 시점과 해지 조건을 확인하십시오.",
      reason: "대금이 늦어지거나 일이 중단됐을 때 감당할 범위를 알아야 합니다.",
      timing: "지급 일정과 해지 조건을 서면으로 확인한 뒤 판단하십시오.",
      advice: "지급일과 해지 시 정산 기준을 계약서에 써 달라고 요청하십시오.",
      suggested_questions: ["지급 조건은 어떻게 물을까요?"],
    },
  ],
  [
    "캐릭터 이름: 다시봄(재회천사).",
    {
      conclusion: "답장을 기다리느라 힘들다면 이번에는 연락을 쉬어 봐요.",
      reason:
        "답장이 없다는 사실만으로 상대 마음이나 재회 여부를 알 수 없어요.",
      timing: "마음이 가라앉을 때까지 보내지 않고 기다려 봐요.",
      advice:
        "전하고 싶은 말을 메모에 적되 보내지 말고, 답이 없을 때 지킬 선을 정해 봐요.",
      suggested_questions: ["마음이 흔들릴 때 뭘 해 볼까요?"],
    },
  ],
]);

export function mockCounselorAnswer(request) {
  if (request.schemaName !== "saju_chat_answer") return undefined;
  const system = request.messages.find((message) => message.role === "system");
  const characterLine = system?.content
    .split("\n")
    .find((line) => line.startsWith("캐릭터 이름: "));
  return answers.get(characterLine);
}
