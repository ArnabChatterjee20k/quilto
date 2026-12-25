//! The bytes that the page sends. When one request to the app fails, Tauri sends all later ones another way until the
//! window closes, and then the bytes arrive as a list of numbers.

use std::borrow::Cow;

use tauri::ipc::InvokeBody;

pub fn bytes_in(body: &InvokeBody) -> Option<Cow<'_, [u8]>> {
    match body {
        InvokeBody::Raw(bytes) => Some(Cow::Borrowed(bytes)),
        InvokeBody::Json(list) => {
            let numbers = list.as_array()?.iter();
            numbers
                .map(|number| u8::try_from(number.as_u64()?).ok())
                .collect::<Option<_>>()
                .map(Cow::Owned)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn takes_bytes_and_lists_of_them_and_nothing_else() {
        let json = |text| InvokeBody::Json(serde_json::from_str(text).unwrap());
        assert_eq!(bytes_in(&InvokeBody::Raw(vec![0, 255])).unwrap(), &[0, 255][..]);
        assert_eq!(bytes_in(&json("[0, 255]")).unwrap(), &[0, 255][..]);
        assert_eq!(bytes_in(&json("[]")).unwrap().len(), 0);
        for other in ["[256]", "[-1]", "[1.5]", "[\"1\"]", "{\"0\": 1}", "null"] {
            assert_eq!(bytes_in(&json(other)), None, "{other}");
        }
    }
}
