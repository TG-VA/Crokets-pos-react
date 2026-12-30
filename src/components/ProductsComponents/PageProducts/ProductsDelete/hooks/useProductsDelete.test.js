import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook } from "@testing-library/react";

const { deleteProductByCodigo, domArgs } = vi.hoisted(() => ({
  deleteProductByCodigo: vi.fn(),
  domArgs: { current: null },
}));

const PRODUCT = { id: "p1", codigo: "750", descripcion: "CROQUETA" };

vi.mock("../../../../../contexts/ProductsContext", () => ({
  useProducts: () => ({
    products: [PRODUCT],
    getProductByCodigo: () => PRODUCT,
    deleteProductByCodigo,
  }),
}));

vi.mock("../../../../../contexts/BranchContext", () => ({
  useBranch: () => ({ branch: { id: "branch-1" } }),
}));

vi.mock("./useProductsDeleteDOM", () => ({
  useProductsDeleteDOM: (args) => {
    domArgs.current = args;
    return { inputRef: { current: null }, focusBarcodeInput: vi.fn() };
  },
}));

import { useProductsDelete } from "./useProductsDelete";

const GRANT_REQUIRED = {
  success: false,
  error: "Se requiere autorizacion",
  code: "42501",
  hint: "ADMIN_GRANT_REQUIRED",
};

const confirmDelete = async (result) => {
  act(() => result.current.setSelectedProduct(PRODUCT));
  act(() => result.current.setConfirmText("ELIMINAR"));
  await act(async () => result.current.handleDelete());
  await act(async () => result.current.appModal.onConfirm());
};

describe("useProductsDelete: autorizacion vencida", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("vuelve a pedir la autorizacion y reintenta el mismo producto", async () => {
    deleteProductByCodigo
      .mockResolvedValueOnce(GRANT_REQUIRED)
      .mockResolvedValueOnce({ success: true });
    const { result } = renderHook(() => useProductsDelete());

    await confirmDelete(result);

    expect(result.current.reauthorizationOpen).toBe(true);
    expect(result.current.branchId).toBe("branch-1");
    expect(domArgs.current.appModalIsOpen).toBe(true);
    expect(result.current.appModal.title).not.toBe(
      "No se pudo eliminar el producto"
    );

    await act(async () => result.current.handleReauthorized());

    expect(result.current.reauthorizationOpen).toBe(false);
    expect(deleteProductByCodigo).toHaveBeenCalledTimes(2);
    expect(deleteProductByCodigo).toHaveBeenLastCalledWith("750");
    expect(result.current.appModal.title).toBe("Producto eliminado");
  });

  it("cerrar la reautorizacion no reintenta", async () => {
    deleteProductByCodigo.mockResolvedValueOnce(GRANT_REQUIRED);
    const { result } = renderHook(() => useProductsDelete());

    await confirmDelete(result);
    act(() => result.current.closeReauthorization());

    expect(result.current.reauthorizationOpen).toBe(false);
    expect(deleteProductByCodigo).toHaveBeenCalledTimes(1);
  });

  it("otro error muestra el mensaje sin pedir autorizacion", async () => {
    deleteProductByCodigo.mockResolvedValueOnce({
      success: false,
      error: "fallo de red",
      code: "08006",
      hint: null,
    });
    const { result } = renderHook(() => useProductsDelete());

    await confirmDelete(result);

    expect(result.current.reauthorizationOpen).toBe(false);
    expect(result.current.appModal.title).toBe(
      "No se pudo eliminar el producto"
    );
  });
});
