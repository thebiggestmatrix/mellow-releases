use adblock::Engine;
use adblock::lists::{FilterSet, ParseOptions};
use adblock::request::Request;
use adblock::resources::{PermissionMask, Resource};
use serde_json::{Value, json};
use std::cell::RefCell;
use std::collections::HashSet;

thread_local! {
    static ENGINE: RefCell<Engine> = RefCell::new(Engine::default());
    static OUTPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

fn give(bytes: Vec<u8>) -> *const u8 {
    OUTPUT.with_borrow_mut(|output| {
        *output = bytes;
        output.as_ptr()
    })
}

fn take(pointer: *mut u8, length: usize) -> Vec<u8> {
    unsafe { Vec::from_raw_parts(pointer, length, length) }
}

#[unsafe(no_mangle)]
pub extern "C" fn reserve(length: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; length].into_boxed_slice()) as *mut u8
}

#[unsafe(no_mangle)]
pub extern "C" fn output_length() -> usize {
    OUTPUT.with_borrow(Vec::len)
}

#[unsafe(no_mangle)]
pub extern "C" fn parse(pointer: *mut u8, length: usize) -> *const u8 {
    let lists: Vec<(String, u8)> = serde_json::from_slice(&take(pointer, length)).unwrap_or_default();
    let mut set = FilterSet::new(false);
    for (text, permissions) in lists {
        set.add_filter_list(
            text,
            ParseOptions {
                permissions: PermissionMask::from_bits(permissions),
                ..Default::default()
            },
        );
    }
    let engine = Engine::new_with_filter_set(set);
    let saved = engine.serialize();
    ENGINE.set(engine);
    give(saved)
}

#[unsafe(no_mangle)]
pub extern "C" fn load(pointer: *mut u8, length: usize) -> bool {
    let mut engine = Engine::default();
    let loaded = engine.deserialize(&take(pointer, length)).is_ok();
    if loaded {
        ENGINE.set(engine);
    }
    loaded
}

#[unsafe(no_mangle)]
pub extern "C" fn use_resources(pointer: *mut u8, length: usize) -> bool {
    match serde_json::from_slice::<Vec<Resource>>(&take(pointer, length)) {
        Ok(resources) => {
            ENGINE.with_borrow_mut(|engine| engine.use_resources(resources));
            true
        }
        Err(_) => false,
    }
}

fn answer(question: &Value) -> Value {
    let text = |name: &str| question[name].as_str().unwrap_or_default();
    let texts = |name: &str| -> Vec<&str> { question[name].as_array().into_iter().flatten().filter_map(Value::as_str).collect() };
    ENGINE.with_borrow(|engine| match text("ask") {
        "request" => match Request::new(text("url"), text("source"), text("type"), text("method")) {
            Ok(request) => {
                let result = engine.check_network_request(&request);
                json!({ "block": result.should_block(), "redirect": result.redirect, "rewritten": result.rewritten_url })
            }
            Err(_) => Value::Null,
        },
        "policy" => Request::new(text("url"), text("source"), text("type"), "get")
            .ok()
            .and_then(|request| engine.get_csp_directives(&request))
            .into(),
        "page" => {
            let page = engine.url_cosmetic_resources(text("url"));
            json!({
                "hide": page.hide_selectors,
                "procedural": page.procedural_actions,
                "exceptions": page.exceptions,
                "script": page.injected_script,
                "generichide": page.generichide,
            })
        }
        "names" => {
            let exceptions: HashSet<String> = texts("exceptions").into_iter().map(String::from).collect();
            engine.hidden_class_id_selectors(texts("classes"), texts("ids"), &exceptions).into()
        }
        _ => Value::Null,
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn ask(pointer: *mut u8, length: usize) -> *const u8 {
    let question = serde_json::from_slice(&take(pointer, length)).unwrap_or(Value::Null);
    give(answer(&question).to_string().into_bytes())
}
