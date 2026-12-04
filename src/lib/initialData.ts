import { newTask, type Task } from "../types";
import { addCustomList, addTodo, saveList } from "../stores/todoLists";
import { addDays, todayId } from "./date";

interface Translate {
  (key: string): string;
}

/** Port of the legacy welcome-wizard sample data. */
export async function createInitialData(t: Translate): Promise<void> {
  const today = todayId();
  const tomorrow = addDays(today, 1);
  const afterTomorrow = addDays(today, 2);
  let counter = 0;
  const createList = async (name: string): Promise<string> => {
    const id = `${today}T${String(Date.now())}${counter++}`;
    await addCustomList(id, name);
    return id;
  };
  const createTask = async (listId: string, text: string, extra: Partial<Task> = {}): Promise<void> => {
    addTodo({ ...newTask(listId, text), ...extra });
    await saveList(listId);
  };

  const list1 = await createList(t("generatedData.list1"));
  const list2 = await createList(t("generatedData.list2"));
  await createList(t("generatedData.list3"));

  await createTask(today, t("generatedData.data2"), { color: "#77e785" });
  await createTask(today, t("generatedData.data3"), { color: "#f9d54a" });
  await createTask(today, t("generatedData.data4"));
  await createTask(tomorrow, t("generatedData.data5"), { color: "#5e6ef2" });
  await createTask(tomorrow, t("generatedData.data11"), {
    desc: t("generatedData.desc1"),
    subTaskList: [
      { text: t("generatedData.subtask1"), checked: false },
      { text: t("generatedData.subtask2"), checked: false }
    ],
    time: "16:20"
  });
  await createTask(afterTomorrow, t("generatedData.data12"));
  await createTask(list1, t("generatedData.data6"));
  await createTask(list1, t("generatedData.data7"));
  await createTask(list1, t("generatedData.data8"));
  await createTask(list2, t("generatedData.data9"), { color: "#ed544b" });
  await createTask(list2, t("generatedData.data10"), { color: "#ed56a1" });
}
