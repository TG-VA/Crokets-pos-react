import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

import ProductsModify from "./ProductsModify";

const { modifyState } = vi.hoisted(() => ({
  modifyState: {
    products: [],
    selectedProduct: null,
    appModal: { isOpen: false },
    closeAppModal: vi.fn(),
    form: {},
    errors: {},
    showError: () => false,
    adminAuthOpen: true,
    branchId: "branch-1",
    handleAdminAuthorized: vi.fn(),
    handleCloseAdminAuth: vi.fn(),
    bodyRef: { current: null },
  },
}));

vi.mock("./hooks/useProductsModify", () => ({
  useProductsModify: () => modifyState,
}));

vi.mock("../../Modals/ProductsSearchModal/ProductsSearchModal", () => ({
  default: () => null,
}));

vi.mock("../../../AppModal/AppModal", () => ({ default: () => null }));

vi.mock("./components/ProductModifyLookup", () => ({ default: () => null }));

// El modal real llama a la edge function: aqui solo importa que la vista le
// pase la accion que acepta el trigger y el callback que guarda.
vi.mock("../../../AdminAuthorizationModal/AdminAuthorizationModal", () => ({
  default: ({ isOpen, action, branchId, onAuthorized, onClose }) =>
    isOpen ? (
      <div data-testid="admin-auth-modal">
        {`${action}|${branchId}`}
        <button type="button" onClick={onAuthorized}>
          autorizar
        </button>
        <button type="button" onClick={onClose}>
          cerrar
        </button>
      </div>
    ) : null,
}));

describe("ProductsModify: autorizacion al desactivar", () => {
  it("pide products_delete_access y guarda al autorizar", () => {
    render(<ProductsModify />);

    expect(screen.getByTestId("admin-auth-modal").textContent).toContain(
      "products_delete_access|branch-1"
    );

    fireEvent.click(screen.getByText("autorizar"));
    expect(modifyState.handleAdminAuthorized).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText("cerrar"));
    expect(modifyState.handleCloseAdminAuth).toHaveBeenCalledTimes(1);
  });
});
