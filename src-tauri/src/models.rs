use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SubTask {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<i64>,
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub checked: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<i64>,
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub checked: bool,
    #[serde(default)]
    pub list_id: String,
    #[serde(default)]
    pub desc: String,
    #[serde(default)]
    pub sub_task_list: Vec<SubTask>,
    #[serde(default)]
    pub priority: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub category: Option<String>,
    #[serde(default)]
    pub time: Option<String>,
    #[serde(default)]
    pub alarm: bool,
    #[serde(default)]
    pub repeating_event: Option<String>,
    /// Planned length in minutes; None means no timer.
    #[serde(default)]
    pub duration: Option<i64>,
    /// Running-timer bookkeeping as opaque JSON so the frontend owns its shape.
    #[serde(default)]
    pub timer: Option<serde_json::Value>,
}

impl Default for Task {
    fn default() -> Self {
        Self {
            id: None,
            text: String::new(),
            checked: false,
            list_id: String::new(),
            desc: String::new(),
            sub_task_list: Vec::new(),
            priority: 0,
            category: None,
            time: None,
            alarm: false,
            repeating_event: None,
            duration: None,
            timer: None,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RepeatingEvent {
    #[serde(default)]
    pub id: String,
    #[serde(default, alias = "start_date", alias = "startDate")]
    pub start_date: Option<String>,
    #[serde(alias = "repeating_rule", alias = "repeatingRule")]
    pub repeating_rule: String,
    #[serde(default, rename = "type")]
    pub kind: Option<String>,
    #[serde(
        default,
        rename = "ocurrencesType",
        alias = "occurrencesType",
        alias = "ocurrences_type",
        alias = "occurrences_type",
        skip_serializing_if = "Option::is_none"
    )]
    pub occurrences_type: Option<String>,
    #[serde(default, alias = "end_date", alias = "endDate", skip_serializing_if = "Option::is_none")]
    pub end_date: Option<String>,
    pub data: Task,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CustomList {
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub position: i64,
}

/// A named, coloured, emoji-tagged bucket. Tasks reference one by id, so a
/// rename or recolour shows up everywhere without touching a task row.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Category {
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub color: String,
    #[serde(default)]
    pub emoji: String,
    #[serde(default)]
    pub position: i64,
}

/// Shape used by legacy `.wtdb` backups for custom lists.
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct LegacyCustomList {
    #[serde(default)]
    pub list_id: String,
    #[serde(default)]
    pub list_name: String,
}

/// One search result. Deliberately not a `Task`: the frontend must reopen the
/// task it already holds in memory, not a detached copy.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub list_id: String,
    pub index: i64,
    pub text: String,
    pub checked: bool,
}
