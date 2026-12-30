// A body with fields of several kinds (Rules/Json.swift): what is taken off is said, not left out.
import Foundation

func jsonChecks() {
    let coder = JSONEncoder()
    coder.outputFormatting = .sortedKeys
    let body: Json = ["bio": "", "year": 2028, "adult": true, "look": ["card": nil, "color": "ice"], "instagram": Json(nil)]
    let said = (try? coder.encode(body)).flatMap { String(data: $0, encoding: .utf8) }
    check("a field taken off is sent as null", said == #"{"adult":true,"bio":"","instagram":null,"look":{"card":null,"color":"ice"},"year":2028}"#)
    check("a name typed with its @ is the name", Typed.plain(" @Ada ") == "Ada" && Typed.same("@ADA", "ada") && !Typed.same("", "") && !Typed.same("ad", "ada"))
    check("a code is its digits", Typed.code("123 456") == "123456" && Typed.code("1234567") == "123456" && Typed.code("ab") == "")
}
